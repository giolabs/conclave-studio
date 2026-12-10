//! "If you accept": what accepting a document changes, read from the documents themselves.
//! Only facts the repo states: the new status, the specs that cite an ADR, the ADRs it
//! replaces, and the tasks a ready spec puts on the board.

use crate::board;
use conclave::doc::{Doc, Kind};
use conclave::index::Index;
use conclave::workflow;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Effect {
    /// The document itself moves to its final status.
    Status,
    /// Another document builds on this one.
    Unblocks,
    /// An older decision this one replaces.
    Replaces,
    /// Something the PO should look at before accepting.
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Impact {
    /// The document the line is about.
    pub id: String,
    pub effect: Effect,
    pub note: String,
}

/// The ids in a frontmatter list such as `adrs: [ADR-0001, "ADR-0002"]`.
pub fn ids(d: &Doc, key: &str) -> Vec<String> {
    d.fm(key)
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim_matches(|c: char| c.is_whitespace() || matches!(c, '[' | ']' | '"' | '\'')).to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn line(id: &str, effect: Effect, note: impl Into<String>) -> Impact {
    Impact { id: id.to_string(), effect, note: note.into() }
}

/// What accepting `d` changes. Empty for a document that is not waiting to be accepted.
pub fn of(idx: &Index, d: &Doc) -> Vec<Impact> {
    let (Some(kind), Some(id)) = (d.kind, d.id.as_deref()) else { return vec![] };
    let (from, to) = workflow::transition(kind);
    if d.status.as_deref() != Some(from) {
        return vec![];
    }
    let mut out = vec![line(id, Effect::Status, if kind == Kind::Adr { format!("becomes {to} at version 1.0.0") } else { format!("becomes {to}") })];
    match kind {
        Kind::Adr => out.extend(adr_lines(idx, d, id)),
        Kind::Spec => out.extend(spec_lines(idx, d, id)),
        Kind::Idea | Kind::Sprint => {}
    }
    out
}

fn adr_lines(idx: &Index, d: &Doc, id: &str) -> Vec<Impact> {
    let mut out: Vec<Impact> = idx
        .of_kind(Kind::Spec)
        .into_iter()
        .filter(|s| ids(s, "adrs").iter().any(|a| a.eq_ignore_ascii_case(id)))
        .filter_map(|s| Some(line(s.id.as_deref()?, Effect::Unblocks, "builds on this decision")))
        .collect();
    out.extend(ids(d, "supersedes").iter().map(|old| line(old, Effect::Replaces, "is replaced by this one: mark it superseded")));
    out
}

fn spec_lines(idx: &Index, d: &Doc, id: &str) -> Vec<Impact> {
    let tasks = board::tasks(&d.text).len();
    let mut out = vec![line(id, Effect::Unblocks, match tasks {
        0 => "has no tasks to assign yet".to_string(),
        1 => "1 task becomes assignable".to_string(),
        n => format!("{n} tasks become assignable"),
    })];
    for adr in ids(d, "adrs") {
        let status = idx.of_kind(Kind::Adr).into_iter().find(|a| a.id.as_deref().is_some_and(|x| x.eq_ignore_ascii_case(&adr))).and_then(|a| a.status.clone());
        match status.as_deref() {
            Some("accepted") => {}
            Some(other) => out.push(line(&adr, Effect::Warning, format!("is still {other}"))),
            None => out.push(line(&adr, Effect::Warning, "is not in the repo")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use conclave::doc::parse;

    fn index(docs: &[(&str, &str, &str, &str, &str)]) -> Index {
        let mut idx = Index::default();
        for (kind, id, status, extra, body) in docs {
            let path = format!("docs/{id}.md");
            idx.docs.insert(path.clone(), parse(&path, &format!("---\nkind: {kind}\nid: {id}\nstatus: {status}\n{extra}---\n# {id}: T\n\n{body}")));
        }
        idx
    }

    fn get<'a>(idx: &'a Index, id: &str) -> &'a Doc {
        idx.docs.values().find(|d| d.id.as_deref() == Some(id)).unwrap()
    }

    #[test]
    fn impact_of_an_adr_names_the_specs_that_cite_it_and_what_it_replaces() {
        let idx = index(&[
            ("adr", "ADR-0005", "proposed", "supersedes: [ADR-0002]\n", ""),
            ("adr", "ADR-0002", "accepted", "", ""),
            ("spec", "SPEC-0003", "draft", "adrs: [ADR-0005, ADR-0001]\n", ""),
            ("spec", "SPEC-0004", "draft", "adrs: []\n", ""),
        ]);
        let lines: Vec<_> = of(&idx, get(&idx, "ADR-0005")).into_iter().map(|i| (i.id, i.effect)).collect();
        assert_eq!(lines, [("ADR-0005".to_string(), Effect::Status), ("SPEC-0003".to_string(), Effect::Unblocks), ("ADR-0002".to_string(), Effect::Replaces)]);
        assert!(of(&idx, get(&idx, "ADR-0002")).is_empty(), "already accepted");
    }

    #[test]
    fn impact_of_a_spec_counts_its_tasks_and_flags_adrs_not_accepted() {
        let idx = index(&[
            ("spec", "SPEC-0003", "draft", "adrs: [ADR-0005, ADR-0001, ADR-0009]\n", "## Tasks\n1. One\n2. Two\n"),
            ("adr", "ADR-0005", "proposed", "", ""),
            ("adr", "ADR-0001", "accepted", "", ""),
        ]);
        let lines = of(&idx, get(&idx, "SPEC-0003"));
        assert_eq!(lines[0].note, "becomes ready");
        assert_eq!(lines[1].note, "2 tasks become assignable");
        let warnings: Vec<_> = lines.iter().filter(|i| i.effect == Effect::Warning).map(|i| (i.id.as_str(), i.note.as_str())).collect();
        assert_eq!(warnings, [("ADR-0005", "is still proposed"), ("ADR-0009", "is not in the repo")]);
    }
}
