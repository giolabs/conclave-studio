//! Grey zones as the TUI needs them: open questions with the options Claude left,
//! and the edits that resolve them. Pure functions over the raw markdown.
//!
//! Option format (written by the skills, under `## Open questions`):
//! ```text
//! - [ ] ¿El descuento va antes o después del IVA?
//!   - a) Antes del IVA, como hoy en total.ts:42 ★
//!   - b) Después del IVA
//! ```
//! `★` marks Claude's recommendation. Choosing `a` leaves
//! `- [x] ¿El descuento va antes o después del IVA? → a) Antes del IVA, como hoy en total.ts:42`.

use crate::doc::{split_frontmatter, strip_comments, strip_inline_code};
use anyhow::{Result, bail};

#[derive(Debug, Clone, PartialEq)]
pub struct Opt {
    pub key: char,
    pub text: String,
    pub recommended: bool,
}

#[derive(Debug, Clone, PartialEq)]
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
        bail!("la pregunta de la línea {line} ya no está abierta (¿se editó el archivo?)");
    };
    let Some(opt) = q.options.iter().find(|o| o.key == key) else {
        bail!("la pregunta de la línea {line} no tiene la opción {key})");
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

/// Remove the `[?]` marker(s) of one line: the person confirms the assumption as written.
pub fn confirm_assumption(raw: &str, line: usize) -> Result<String> {
    let mut lines: Vec<String> = raw.split('\n').map(str::to_string).collect();
    let Some(l) = lines.get_mut(line.wrapping_sub(1)) else {
        bail!("la línea {line} no existe");
    };
    if !l.contains("[?]") {
        bail!("la línea {line} ya no tiene `[?]` (¿se editó el archivo?)");
    }
    let fixed = l.replace(" [?]", "").replace("[?] ", "").replace("[?]", "");
    *l = fixed;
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

    const SPEC: &str = "---\nkind: spec\nid: SPEC-0005\nstatus: draft\ncapacity: \"[?]\"\n---\n# SPEC-0005: Total\n\n## Why\nEl total sale mal.\n\n## Business rules\n1. BR-1: no se combina [?]\n\n## Open questions\n<!-- vaciar para ready -->\n- [ ] ¿Antes o después del IVA?\n  - a) Antes del IVA ★\n  - b) Después del IVA\n- [x] Ya resuelta\n  - a) vieja\n- [ ] ¿Quién decide?\n";

    #[test]
    fn finds_questions_and_options() {
        let qs = questions(SPEC);
        assert_eq!(qs.len(), 2, "{qs:?}");
        assert_eq!(qs[0].line, 17);
        assert_eq!(qs[0].text, "¿Antes o después del IVA?");
        assert_eq!(qs[0].options, vec![Opt { key: 'a', text: "Antes del IVA".into(), recommended: true }, Opt { key: 'b', text: "Después del IVA".into(), recommended: false }]);
        assert_eq!(qs[1].line, 22);
        assert!(qs[1].options.is_empty());
    }

    #[test]
    fn choosing_ticks_and_records() {
        let out = choose(SPEC, 17, 'b').unwrap();
        assert!(out.contains("- [x] ¿Antes o después del IVA? → b) Después del IVA\n- [x] Ya resuelta"), "{out}");
        assert_eq!(questions(&out).len(), 1);
        let d = crate::doc::parse("x.md", &out);
        assert_eq!(d.open_questions.len(), 1, "{:?}", d.open_questions);
        assert!(choose(SPEC, 17, 'z').is_err());
        assert!(choose(&out, 17, 'a').is_err(), "already resolved");
    }

    #[test]
    fn confirming_removes_marker() {
        let out = confirm_assumption(SPEC, 13).unwrap();
        assert!(out.contains("1. BR-1: no se combina\n"));
        assert!(confirm_assumption(&out, 13).is_err());
        assert_eq!(frontmatter_line(SPEC, "capacity"), Some(5));
    }

    #[test]
    fn section_helpers() {
        assert_eq!(section_stats(SPEC), (1, 3));
        assert_eq!(section(SPEC, "Why"), vec!["El total sale mal.".to_string()]);
    }
}
