//! Grey zones as the TUI and Studio need them: open questions with the options Claude left,
//! and the edits that resolve them. Pure functions over the raw markdown.
//!
//! Option format (written by the skills, under `## Open questions`):
//! ```text
//! - [ ] Is the discount applied before or after VAT?
//!   - a) Before VAT, as total.ts:42 does today ★
//!   - b) After VAT
//! ```
//! `★` marks Claude's recommendation. Choosing `a` leaves
//! `- [x] Is the discount applied before or after VAT? → a) Before VAT, as total.ts:42 does today`.

use crate::doc::{split_frontmatter, strip_comments, strip_inline_code};
use anyhow::{Result, bail};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Opt {
    pub key: char,
    pub text: String,
    pub recommended: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Question {
    /// 1-based line in the file.
    pub line: usize,
    pub text: String,
    pub options: Vec<Opt>,
}

fn option_of(line: &str) -> Option<Opt> {
    if !line.starts_with([' ', '\t']) {
        return None;
    }
    let item = line.trim().strip_prefix("- ")?;
    let item = item.strip_prefix("→ ").unwrap_or(item);
    let mut chars = item.chars();
    let key = chars.next().filter(|c| c.is_ascii_lowercase())?;
    let text = chars.as_str().strip_prefix(") ")?;
    let recommended = text.contains('★');
    Some(Opt { key, text: text.replace('★', "").trim().to_string(), recommended })
}

/// Body lines (comments blanked, line numbers kept) with their section and whether they sit in a code fence.
fn body_lines(raw: &str) -> Vec<(usize, String, String, bool)> {
    let (fm, _) = split_frontmatter(raw);
    let skip = if fm.is_empty() && !raw.starts_with("---") { 0 } else { fm.lines().count() + 2 };
    let clean = strip_comments(raw);
    let mut out = Vec::new();
    let mut section = String::new();
    let mut fence = false;
    for (i, line) in clean.split('\n').enumerate().skip(skip) {
        let t = line.trim();
        if t.starts_with("```") {
            fence = !fence;
            continue;
        }
        if !fence && let Some(h) = t.strip_prefix("## ") {
            section = h.trim().to_ascii_lowercase();
        }
        out.push((i + 1, section.clone(), line.to_string(), fence));
    }
    out
}

/// Unchecked questions under `## Open questions`, each with its options.
pub fn questions(raw: &str) -> Vec<Question> {
    let mut out: Vec<Question> = Vec::new();
    for (n, section, line, fence) in body_lines(raw) {
        if fence || section != "open questions" {
            continue;
        }
        if let Some(o) = option_of(&line) {
            if let Some(q) = out.last_mut() {
                q.options.push(o);
            }
            continue;
        }
        if line.starts_with([' ', '\t']) {
            continue;
        }
        if let Some(item) = line.trim().strip_prefix("- ").or_else(|| line.trim().strip_prefix("* ")) {
            if item.to_ascii_lowercase().starts_with("[x]") {
                // a checked question ends the previous one; its options don't belong to anybody
                out.push(Question { line: 0, text: String::new(), options: vec![] });
                continue;
            }
            out.push(Question { line: n, text: item.trim_start_matches("[ ]").trim().to_string(), options: vec![] });
        }
    }
    out.retain(|q| q.line > 0);
    out
}

/// Tick the question at `line` and record the chosen option next to it; drops the option lines.
pub fn choose(raw: &str, line: usize, key: char) -> Result<String> {
    let Some(q) = questions(raw).into_iter().find(|q| q.line == line) else {
        bail!("the question on line {line} is no longer open (was the file edited?)");
    };
    let Some(opt) = q.options.iter().find(|o| o.key == key) else {
        bail!("the question on line {line} has no option {key})");
    };
    let mut lines: Vec<String> = raw.split('\n').map(str::to_string).collect();
    let idx = line - 1;
    let cur = lines[idx].trim_end_matches('\r');
    let cr = if lines[idx].ends_with('\r') { "\r" } else { "" };
    let ticked = cur.replacen("[ ]", "[x]", 1);
    let ticked = if ticked == cur { cur.replacen("- ", "- [x] ", 1) } else { ticked };
    lines[idx] = format!("{ticked} → {key}) {}{cr}", opt.text);
    let mut end = idx + 1;
    while end < lines.len() && option_of(lines[end].trim_end_matches('\r')).is_some() {
        end += 1;
    }
    lines.drain(idx + 1..end);
    Ok(lines.join("\n"))
}

/// Tick the question at `line` with the person's own answer, for a question that came
/// without options (`- [ ] Q` becomes `- [x] Q → answer`). Its option lines, if any, go.
pub fn answer_in_words(raw: &str, line: usize, words: &str) -> Result<String> {
    let words = words.split_whitespace().collect::<Vec<_>>().join(" ");
    if words.is_empty() {
        bail!("write the answer first");
    }
    if !questions(raw).iter().any(|q| q.line == line) {
        bail!("the question on line {line} is no longer open (was the file edited?)");
    }
    let mut lines: Vec<String> = raw.split('\n').map(str::to_string).collect();
    let idx = line - 1;
    let cur = lines[idx].trim_end_matches('\r');
    let cr = if lines[idx].ends_with('\r') { "\r" } else { "" };
    let ticked = cur.replacen("[ ]", "[x]", 1);
    let ticked = if ticked == cur { cur.replacen("- ", "- [x] ", 1) } else { ticked };
    lines[idx] = format!("{ticked} → {words}{cr}");
    let mut end = idx + 1;
    while end < lines.len() && option_of(lines[end].trim_end_matches('\r')).is_some() {
        end += 1;
    }
    lines.drain(idx + 1..end);
    Ok(lines.join("\n"))
}

/// Remove the `[?]` marker(s) of one line: the person confirms the assumption as written.
pub fn confirm_assumption(raw: &str, line: usize) -> Result<String> {
    let mut lines: Vec<String> = raw.split('\n').map(str::to_string).collect();
    let Some(l) = lines.get_mut(line.wrapping_sub(1)) else {
        bail!("line {line} does not exist");
    };
    if !l.contains("[?]") {
        bail!("line {line} no longer has `[?]` (was the file edited?)");
    }
    let fixed = l.replace(" [?]", "").replace("[?] ", "").replace("[?]", "");
    *l = fixed;
    Ok(lines.join("\n"))
}

/// An assumption's line split into what stays (indent, list marker) and what the person
/// rewrites, without its `[?]` markers: `1. BR-1: [?]` gives (`1. `, `BR-1:`).
pub fn assumption_parts(line: &str) -> (String, String) {
    let indent = &line[..line.len() - line.trim_start().len()];
    let rest = line.trim_start();
    let marker_len = ["- ", "* "].iter().find(|m| rest.starts_with(**m)).map(|m| m.len()).or_else(|| {
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        (digits > 0 && rest[digits..].starts_with(". ")).then_some(digits + 2)
    });
    let (marker, content) = rest.split_at(marker_len.unwrap_or(0));
    let content = content.replace("`[?]`", "").replace("[?]", "");
    (format!("{indent}{marker}"), content.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// Replace the content of the assumption on `line` with the person's text, keeping its indent
/// and list marker. The line must still hold a `[?]`.
pub fn rewrite_assumption(raw: &str, line: usize, text: &str) -> Result<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() || text.contains("[?]") {
        bail!("write what it should say, without `[?]`");
    }
    let mut lines: Vec<String> = raw.split('\n').map(str::to_string).collect();
    let Some(l) = lines.get_mut(line.wrapping_sub(1)) else {
        bail!("line {line} does not exist");
    };
    if !l.contains("[?]") {
        bail!("line {line} no longer has `[?]` (was the file edited?)");
    }
    let cr = if l.ends_with('\r') { "\r" } else { "" };
    let (keep, _) = assumption_parts(l.trim_end_matches('\r'));
    *l = format!("{keep}{text}{cr}");
    Ok(lines.join("\n"))
}

/// Line of a frontmatter key, for assumptions reported as `key: value`.
pub fn frontmatter_line(raw: &str, key: &str) -> Option<usize> {
    raw.split('\n').position(|l| l.split(':').next().map(|k| k.trim() == key && !l.starts_with(' ')).unwrap_or(false)).map(|i| i + 1)
}

/// (sections without grey zones, total sections), for the "ready to accept" gauge.
pub fn section_stats(raw: &str) -> (usize, usize) {
    let mut sections: Vec<(String, bool)> = Vec::new();
    for (_, section, line, fence) in body_lines(raw) {
        let t = line.trim();
        if !fence && t.starts_with("## ") {
            sections.push((section, false));
            continue;
        }
        let Some(last) = sections.last_mut() else { continue };
        let open_q = section == "open questions"
            && !fence
            && !line.starts_with([' ', '\t'])
            && t.strip_prefix("- ").is_some_and(|i| !i.to_ascii_lowercase().starts_with("[x]"));
        if (!fence && strip_inline_code(t).contains("[?]")) || open_q {
            last.1 = true;
        }
    }
    (sections.iter().filter(|s| !s.1).count(), sections.len())
}

/// Non-empty lines of a `## section` (comments and code fences dropped), for the detail pane.
pub fn section(raw: &str, name: &str) -> Vec<String> {
    let name = name.to_ascii_lowercase();
    body_lines(raw)
        .into_iter()
        .filter(|(_, s, l, fence)| *s == name && !fence && !l.trim().is_empty() && !l.trim().starts_with("## "))
        .map(|(_, _, l, _)| l.trim().to_string())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: &str = "---\nkind: spec\nid: SPEC-0005\nstatus: draft\ncapacity: \"[?]\"\n---\n# SPEC-0005: Total\n\n## Why\nThe total is wrong.\n\n## Business rules\n1. BR-1: does not stack [?]\n\n## Open questions\n<!-- empty it for ready -->\n- [ ] Before or after VAT?\n  - a) Before VAT ★\n  - b) After VAT\n- [x] Already resolved\n  - a) old\n- [ ] Who decides?\n";

    #[test]
    fn spanish_prose_is_supported() {
        // Docs written with `lang = "es"` keep working: headings are English, prose is not parsed.
        let raw = "## Open questions\n- [ ] ¿Antes o después del IVA?\n  - a) Antes del IVA ★\n  - b) Después del IVA\n";
        let qs = questions(raw);
        assert_eq!(qs[0].text, "¿Antes o después del IVA?");
        assert!(choose(raw, 2, 'b').unwrap().contains("- [x] ¿Antes o después del IVA? → b) Después del IVA"));
    }

    #[test]
    fn finds_questions_and_options() {
        let qs = questions(SPEC);
        assert_eq!(qs.len(), 2, "{qs:?}");
        assert_eq!(qs[0].line, 17);
        assert_eq!(qs[0].text, "Before or after VAT?");
        assert_eq!(qs[0].options, vec![Opt { key: 'a', text: "Before VAT".into(), recommended: true }, Opt { key: 'b', text: "After VAT".into(), recommended: false }]);
        assert_eq!(qs[1].line, 22);
        assert!(qs[1].options.is_empty());
    }

    #[test]
    fn choosing_ticks_and_records() {
        let out = choose(SPEC, 17, 'b').unwrap();
        assert!(out.contains("- [x] Before or after VAT? → b) After VAT\n- [x] Already resolved"), "{out}");
        assert_eq!(questions(&out).len(), 1);
        let d = crate::doc::parse("x.md", &out);
        assert_eq!(d.open_questions.len(), 1, "{:?}", d.open_questions);
        assert!(choose(SPEC, 17, 'z').is_err());
        assert!(choose(&out, 17, 'a').is_err(), "already resolved");
    }

    #[test]
    fn confirming_removes_marker() {
        let out = confirm_assumption(SPEC, 13).unwrap();
        assert!(out.contains("1. BR-1: does not stack\n"));
        assert!(confirm_assumption(&out, 13).is_err());
        assert_eq!(frontmatter_line(SPEC, "capacity"), Some(5));
    }

    #[test]
    fn section_helpers() {
        assert_eq!(section_stats(SPEC), (1, 3));
        assert_eq!(section(SPEC, "Why"), vec!["The total is wrong.".to_string()]);
    }

    #[test]
    fn arrow_options_in_existing_documents_can_be_selected() {
        let raw = "## Open questions\n- [ ] Which policy?\n  - → a) First policy\n  - → b) Second policy ★\n  - → Supporting detail.\n";
        let question = &questions(raw)[0];
        assert_eq!(question.options.len(), 2);
        assert!(question.options[1].recommended);
        let chosen = choose(raw, question.line, 'b').unwrap();
        assert_eq!(chosen, "## Open questions\n- [x] Which policy? → b) Second policy\n  - → Supporting detail.\n");
    }

    #[test]
    fn a_question_without_options_takes_the_answer_in_words() {
        let raw = "# X\n\n## Open questions\n- [ ] When do we enable the remote cache?\n- [ ] Other\n";
        let out = answer_in_words(raw, 4, "  When CI takes\n over 10 minutes ").unwrap();
        assert!(out.contains("- [x] When do we enable the remote cache? → When CI takes over 10 minutes\n- [ ] Other"), "{out}");
        assert_eq!(questions(&out).len(), 1);
        assert!(answer_in_words(raw, 4, " ").is_err());
        assert!(answer_in_words(&out, 4, "again").is_err());
    }

    #[test]
    fn an_assumption_is_rewritten_in_place_keeping_its_marker() {
        assert_eq!(assumption_parts("1. BR-1: [?]"), ("1. ".to_string(), "BR-1:".to_string()));
        assert_eq!(assumption_parts("- [?] What this spec covers."), ("- ".to_string(), "What this spec covers.".to_string()));
        assert_eq!(assumption_parts("1. [?] Steps → verify: `[?]`").1, "Steps → verify:");
        let raw = "# S\n\n## Business rules\n1. BR-1: [?]\n";
        let out = rewrite_assumption(raw, 4, "BR-1: every service has a healthcheck").unwrap();
        assert_eq!(out, "# S\n\n## Business rules\n1. BR-1: every service has a healthcheck\n");
        assert!(rewrite_assumption(&out, 4, "again").is_err(), "the line has no [?] any more");
        assert!(rewrite_assumption(raw, 4, "still [?]").is_err());
    }
}
