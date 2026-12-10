use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Idea,
    Adr,
    Spec,
    Sprint,
}

impl Kind {
    /// Every kind, in pipeline order: idea → ADR → spec → sprint.
    pub const ALL: [Kind; 4] = [Kind::Idea, Kind::Adr, Kind::Spec, Kind::Sprint];

    pub fn parse(s: &str) -> Option<Kind> {
        match s.trim().to_ascii_lowercase().as_str() {
            "idea" => Some(Kind::Idea),
            "adr" => Some(Kind::Adr),
            "spec" => Some(Kind::Spec),
            "sprint" => Some(Kind::Sprint),
            _ => None,
        }
    }
    pub fn as_str(&self) -> &'static str {
        match self {
            Kind::Idea => "idea",
            Kind::Adr => "adr",
            Kind::Spec => "spec",
            Kind::Sprint => "sprint",
        }
    }
}

/// A markdown file, parsed into the parts conclave cares about.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Doc {
    pub path: String,
    pub kind: Option<Kind>,
    pub id: Option<String>,
    pub title: Option<String>,
    pub status: Option<String>,
    pub frontmatter: BTreeMap<String, String>,
    pub headings: Vec<String>,
    /// Bullets under "## Open questions" that are not checked off.
    pub open_questions: Vec<String>,
    /// Lines that still carry a `[?]` assumption marker.
    pub assumptions: Vec<String>,
    /// Bullets under "## Rules".
    pub rules: Vec<String>,
    /// Commands inside code blocks under "## Verify".
    pub verify: Vec<String>,
    /// Body text without frontmatter and HTML comments (used for search).
    pub text: String,
}

impl Doc {
    pub fn fm(&self, key: &str) -> Option<&str> {
        self.frontmatter.get(key).map(|s| s.as_str()).filter(|s| !s.is_empty())
    }
}

pub fn strip_comments(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        match rest[start..].find("-->") {
            Some(end) => {
                // keep the newlines so line numbers still match the file
                out.extend(rest[start..start + end].chars().filter(|c| *c == '\n'));
                rest = &rest[start + end + 3..];
            }
            None => {
                rest = "";
                break;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Drop `inline code` spans, so a documented "`[?]`" is not taken as a marker.
pub fn strip_inline_code(line: &str) -> String {
    let mut out = String::new();
    for (i, part) in line.split('`').enumerate() {
        if i % 2 == 0 {
            out.push_str(part);
        }
    }
    out
}

/// Split `---\nyaml\n---\nbody` into (yaml, body). No frontmatter → ("", whole).
pub fn split_frontmatter(raw: &str) -> (&str, &str) {
    let trimmed = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    if let Some(after) = trimmed.strip_prefix("---\n").or_else(|| trimmed.strip_prefix("---\r\n")) {
        for marker in ["\n---\n", "\n---\r\n"] {
            if let Some(end) = after.find(marker) {
                return (&after[..end], &after[end + marker.len()..]);
            }
        }
        if let Some(stripped) = after.strip_suffix("\n---") {
            return (stripped, "");
        }
    }
    ("", trimmed)
}

fn yaml_to_string(v: &serde_yaml::Value) -> String {
    match v {
        serde_yaml::Value::Null => String::new(),
        serde_yaml::Value::Bool(b) => b.to_string(),
        serde_yaml::Value::Number(n) => n.to_string(),
        serde_yaml::Value::String(s) => s.clone(),
        serde_yaml::Value::Sequence(seq) => {
            seq.iter().map(yaml_to_string).collect::<Vec<_>>().join(", ")
        }
        other => serde_yaml::to_string(other).unwrap_or_default().trim().to_string(),
    }
}

fn section_key(heading: &str) -> String {
    heading.trim().to_ascii_lowercase()
}

/// Frontmatter keys with their values flattened to strings; invalid YAML yields an empty map.
fn parse_frontmatter(fm_raw: &str) -> BTreeMap<String, String> {
    let mut frontmatter = BTreeMap::new();
    if !fm_raw.trim().is_empty()
        && let Ok(serde_yaml::Value::Mapping(map)) = serde_yaml::from_str::<serde_yaml::Value>(fm_raw)
    {
        for (k, v) in map {
            if let Some(k) = k.as_str() {
                frontmatter.insert(k.to_string(), yaml_to_string(&v));
            }
        }
    }
    frontmatter
}

/// Files a body bullet under the section it belongs to (open questions or rules).
fn push_bullet(doc: &mut Doc, section: &str, line: &str, item: &str, lineno: usize) {
    match section {
        // Indented bullets under a question are its options (`  - a) ...`), not questions.
        "open questions" if !line.starts_with([' ', '\t']) => {
            let lower = item.to_ascii_lowercase();
            if !(lower.starts_with("[x]")) {
                doc.open_questions.push(format!("L{lineno}: {}", item.trim_start_matches("[ ]").trim()));
            }
        }
        "rules" => doc.rules.push(item.to_string()),
        _ => {}
    }
}

pub fn parse(path: &str, raw: &str) -> Doc {
    let (fm_raw, body_raw) = split_frontmatter(raw);
    let frontmatter = parse_frontmatter(fm_raw);
    let body = strip_comments(body_raw);
    // 1-based line number of the body's first line inside the file.
    let offset = if fm_raw.is_empty() && !raw.starts_with("---") { 1 } else { fm_raw.lines().count() + 3 };

    let mut doc = Doc { path: path.to_string(), ..Default::default() };
    let mut section = String::new();
    let mut in_fence = false;
    for (i, line) in body.lines().enumerate() {
        let lineno = i + offset;
        let t = line.trim();
        if t.starts_with("```") {
            in_fence = !in_fence;
            continue;
        }
        if in_fence {
            if section == "verify" && !t.is_empty() && !t.starts_with('#') {
                doc.verify.push(t.to_string());
            }
            continue;
        }
        if let Some(h) = t.strip_prefix("# ") {
            if doc.title.is_none() {
                doc.title = Some(h.trim().to_string());
            }
            continue;
        }
        if let Some(h) = t.strip_prefix("## ") {
            section = section_key(h);
            doc.headings.push(h.trim().to_string());
            continue;
        }
        if strip_inline_code(t).contains("[?]") {
            doc.assumptions.push(format!("L{lineno}: {t}"));
        }
        let bullet = t.strip_prefix("- ").or_else(|| t.strip_prefix("* "));
        if let Some(item) = bullet {
            push_bullet(&mut doc, &section, line, item, lineno);
        }
    }

    for (k, v) in &frontmatter {
        if v.contains("[?]") {
            doc.assumptions.push(format!("{k}: {v}"));
        }
    }
    doc.kind = frontmatter.get("kind").and_then(|k| Kind::parse(k));
    doc.id = frontmatter.get("id").cloned().filter(|s| !s.is_empty());
    doc.status = frontmatter.get("status").cloned().filter(|s| !s.is_empty());
    doc.frontmatter = frontmatter;
    doc.text = body;
    doc
}

/// Replace (or append) a `key: value` line inside the frontmatter, keeping comments.
pub fn set_frontmatter(raw: &str, key: &str, value: &str) -> String {
    let (fm, body) = split_frontmatter(raw);
    if fm.is_empty() && !raw.starts_with("---") {
        return format!("---\n{key}: {value}\n---\n{raw}");
    }
    let mut found = false;
    let mut lines: Vec<String> = fm
        .lines()
        .map(|l| {
            if !found && l.split(':').next().map(|k| k.trim() == key && !l.starts_with(' ')).unwrap_or(false) {
                found = true;
                let comment = l.find(" #").map(|i| format!("  {}", l[i..].trim())).unwrap_or_default();
                format!("{key}: {value}{comment}")
            } else {
                l.to_string()
            }
        })
        .collect();
    if !found {
        lines.push(format!("{key}: {value}"));
    }
    format!("---\n{}\n---\n{}", lines.join("\n"), body)
}

/// Today's date as YYYY-MM-DD (UTC), without pulling a date crate.
pub fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    const ADR: &str = "---\nkind: adr\nid: ADR-0001\nstatus: proposed  # proposed | accepted\nversion: 0.1.0\n---\n# ADR-0001: Use X\n\n<!-- guide: [?] this does not count -->\n## Decision\nWe use X [?] still needs measuring.\n\n## Rules\n- MUST use X.\n- MUST NOT use Y.\n\n## Verify\n```bash\n# comment\n! grep -rn Y src\n```\n\n## Open questions\n- [ ] What happens with Z?\n- [x] Resolved\n";

    #[test]
    fn parses_sections() {
        let d = parse("docs/adr/ADR-0001.md", ADR);
        assert_eq!(d.kind, Some(Kind::Adr));
        assert_eq!(d.id.as_deref(), Some("ADR-0001"));
        assert_eq!(d.status.as_deref(), Some("proposed"));
        assert_eq!(d.title.as_deref(), Some("ADR-0001: Use X"));
        assert_eq!(d.rules.len(), 2);
        assert_eq!(d.verify, vec!["! grep -rn Y src".to_string()]);
        assert_eq!(d.open_questions, vec!["L24: What happens with Z?".to_string()]);
        assert!(d.assumptions[0].starts_with("L11:"), "{:?}", d.assumptions);
        assert_eq!(d.assumptions.len(), 1, "markers inside comments must not count");
        let d = parse("x", "## Open questions\n- [ ] A or B?\n  - a) A ★\n  - b) B\n");
        assert_eq!(d.open_questions.len(), 1, "options are not questions: {:?}", d.open_questions);
        let d = parse("x", "# t\n\nUse `[?]` to mark assumptions.\n");
        assert!(d.assumptions.is_empty(), "markers inside inline code must not count");
    }

    #[test]
    fn sets_frontmatter_keeping_comment() {
        let out = set_frontmatter(ADR, "status", "accepted");
        assert!(out.contains("status: accepted  # proposed | accepted"));
        let out = set_frontmatter(&out, "accepted", "2026-12-10");
        assert!(out.contains("accepted: 2026-12-10\n---"));
        assert_eq!(parse("x", &out).status.as_deref(), Some("accepted"));
    }

    #[test]
    fn today_is_iso() {
        let t = today();
        assert_eq!(t.len(), 10);
        assert_eq!(&t[4..5], "-");
    }
}
