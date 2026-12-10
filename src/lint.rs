//! Structural checks and "grey zone" detection for ADR, spec and sprint docs.

use crate::doc::{Doc, Kind};
use crate::templates::required_sections;
use serde::Serialize;

#[derive(Debug, Serialize, Default)]
pub struct Report {
    pub path: String,
    pub id: Option<String>,
    pub kind: Option<Kind>,
    pub status: Option<String>,
    /// Broken structure: the document is not valid.
    pub errors: Vec<String>,
    /// Grey zones: open questions and `[?]` assumptions. They block accept / ready.
    pub blockers: Vec<String>,
}

impl Report {
    pub fn ok(&self, strict: bool) -> bool {
        self.errors.is_empty() && (!strict || self.blockers.is_empty())
    }
}

pub fn valid_statuses(kind: Kind) -> &'static [&'static str] {
    match kind {
        Kind::Adr => &["proposed", "accepted", "superseded", "rejected"],
        Kind::Spec => &["draft", "ready", "done"],
        Kind::Sprint => &["planned", "active", "closed"],
    }
}

/// Statuses that promise "no grey zones left".
fn is_final(kind: Kind, status: &str) -> bool {
    matches!((kind, status), (Kind::Adr, "accepted") | (Kind::Spec, "ready" | "done") | (Kind::Sprint, "active" | "closed"))
}

pub fn check(d: &Doc) -> Report {
    let mut r = Report { path: d.path.clone(), id: d.id.clone(), kind: d.kind, status: d.status.clone(), ..Default::default() };
    let Some(kind) = d.kind else {
        r.errors.push("falta `kind: adr|spec|sprint` en el frontmatter".into());
        return r;
    };
    if d.id.is_none() {
        r.errors.push("falta `id` en el frontmatter".into());
    }
    match d.status.as_deref() {
        None => r.errors.push("falta `status` en el frontmatter".into()),
        Some(s) if !valid_statuses(kind).contains(&s) => {
            r.errors.push(format!("status `{s}` inválido; usá uno de: {}", valid_statuses(kind).join(", ")))
        }
        _ => {}
    }
    if d.title.is_none() {
        r.errors.push("falta el título (`# ID: título`)".into());
    }
    for s in required_sections(kind) {
        if !d.headings.iter().any(|h| h.eq_ignore_ascii_case(s)) {
            r.errors.push(format!("falta la sección `## {s}`"));
        }
    }
    match kind {
        Kind::Adr => {
            if d.fm("version").is_none() {
                r.errors.push("falta `version` (semver) en el frontmatter".into());
            }
            if d.rules.is_empty() {
                r.errors.push("`## Rules` no tiene reglas".into());
            }
            for rule in &d.rules {
                if !["MUST", "SHOULD", "MAY"].iter().any(|k| rule.contains(k)) {
                    r.errors.push(format!("regla sin MUST/MUST NOT/SHOULD: `{rule}`"));
                }
            }
            if d.verify.is_empty() {
                r.errors.push("`## Verify` no tiene comandos en un bloque de código".into());
            }
            if d.fm("applies_to").is_none() {
                r.blockers.push("`applies_to` vacío: el agente no sabe a qué archivos aplica".into());
            }
        }
        Kind::Spec => {
            match d.fm("type") {
                Some("feature") | Some("bug") => {}
                _ => r.errors.push("`type` debe ser feature o bug".into()),
            }
            if !d.text.contains("### Requirement:") {
                r.errors.push("`## Requirements` necesita al menos un `### Requirement:`".into());
            }
            if !d.text.contains("#### Scenario:") {
                r.errors.push("cada requisito necesita al menos un `#### Scenario:`".into());
            }
        }
        Kind::Sprint => {}
    }
    for q in &d.open_questions {
        r.blockers.push(format!("pregunta abierta: {q}"));
    }
    for a in &d.assumptions {
        r.blockers.push(format!("supuesto sin resolver: {a}"));
    }
    if let Some(s) = d.status.as_deref()
        && is_final(kind, s)
        && !r.blockers.is_empty()
    {
        r.errors.push(format!("está en `{s}` pero tiene {} zona(s) gris(es)", r.blockers.len()));
    }
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::parse;
    use crate::templates::{Vars, render};

    fn fresh(kind: Kind) -> String {
        render(kind, "es", &Vars { id: "ADR-0001", num: "0001", title: "T", date: "2026-12-10", spec_type: "feature" })
    }

    #[test]
    fn fresh_doc_is_valid_but_blocked() {
        for k in [Kind::Adr, Kind::Spec, Kind::Sprint] {
            let r = check(&parse("x.md", &fresh(k)));
            assert!(r.errors.is_empty(), "{k:?}: {:?}", r.errors);
            assert!(!r.blockers.is_empty());
            assert!(r.ok(false) && !r.ok(true));
        }
    }

    #[test]
    fn accepted_with_grey_zones_is_an_error() {
        let raw = fresh(Kind::Adr).replace("status: proposed", "status: accepted");
        let r = check(&parse("x.md", &raw));
        assert!(r.errors.iter().any(|e| e.contains("zona")));
    }

    #[test]
    fn rule_without_keyword_is_an_error() {
        let raw = fresh(Kind::Adr).replace("- R-0001-1 MUST [?]", "- usar cosas lindas");
        let r = check(&parse("x.md", &raw));
        assert!(r.errors.iter().any(|e| e.contains("regla sin")));
    }

    #[test]
    fn missing_kind() {
        let r = check(&parse("x.md", "# hola\n"));
        assert_eq!(r.errors.len(), 1);
    }
}
