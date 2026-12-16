//! The Documents and Sprints screens and search: every document of the repo with a kind and
//! an id, read from the same index the CLI uses. Computed on each call, never stored (BR-2).

use anyhow::Result;
use conclave::doc::{Doc, Kind};
use conclave::index::Index;
use conclave::lint;
use serde::Serialize;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// One row of the Documents list. Sprints also carry their dates and the specs they name.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DocRow {
    pub id: String,
    pub kind: Kind,
    pub path: String,
    pub title: String,
    pub status: String,
    pub version: Option<String>,
    /// Open questions and `[?]` markers that block the next status.
    pub grey_zones: usize,
    pub rules: usize,
    pub verify: usize,
    pub goal: Option<String>,
    pub start: Option<String>,
    pub end: Option<String>,
    /// For a sprint: the specs its text names, in id order.
    pub specs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchHit {
    /// Missing for markdown that is not a conclave document (README, notes).
    pub id: Option<String>,
    pub kind: Option<Kind>,
    pub path: String,
    pub title: String,
    pub status: Option<String>,
    pub snippet: String,
}

#[derive(Serialize)]
pub struct ActivityDocument {
    pub id: Option<String>,
    pub title: String,
    pub path: String,
    pub status: Option<String>,
    pub at_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reviewed_at: Option<u64>,
}

/// Recent repository Markdown for the operations timeline, including Discovery drafts.
pub fn activity_documents(root: &Path) -> Vec<ActivityDocument> {
    let mut docs: Vec<_> = conclave::index::markdown_files(root).into_iter().filter_map(|file| {
        let path = file.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
        if !path.starts_with("docs/") {
            return None;
        }
        let modified = file.metadata().ok()?.modified().ok()?;
        Some((modified, path, file))
    }).collect();
    docs.sort_unstable_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    docs.into_iter().take(100).filter_map(|(modified, path, file)| {
        let text = std::fs::read_to_string(file).ok()?;
        let doc = conclave::doc::parse(&path, &text);
        let at_ms = modified.duration_since(UNIX_EPOCH).ok()?.as_millis().try_into().ok()?;
        let fallback = path.rsplit('/').next().unwrap_or(&path);
        let title = doc.title.as_deref().unwrap_or(fallback);
        let title = doc.id.as_deref().and_then(|id| title.strip_prefix(id))
            .map_or(title, |title| title.trim_start_matches(':').trim());
        let reviewed_at = doc.id.as_deref().and_then(|id| match crate::grey_review::load(root, id) {
            Ok(review) => review.and_then(|review| (!review.patch.is_empty()).then_some(review.finished_at).flatten()),
            Err(error) => {
                crate::logs::warn("review", &format!("could not read the review for {id}: {error:#}"));
                None
            }
        });
        Some(ActivityDocument {
            id: doc.id,
            title: title.to_string(),
            path,
            status: doc.status,
            at_ms,
            reviewed_at,
        })
    }).collect()
}

pub fn documents(root: &Path) -> Result<Vec<DocRow>> {
    let idx = Index::build(root)?;
    Ok(rows(idx.docs.values()))
}

/// Rows for these documents, by kind in pipeline order and then by id. Pure, so tests need no repo.
pub fn rows<'a>(docs: impl IntoIterator<Item = &'a Doc> + Clone) -> Vec<DocRow> {
    let spec_ids: Vec<&str> = docs.clone().into_iter().filter(|d| d.kind == Some(Kind::Spec)).filter_map(|d| d.id.as_deref()).collect();
    let mut out: Vec<DocRow> = docs.into_iter().filter_map(|d| row(d, &spec_ids)).collect();
    out.sort_by_key(|r| (Kind::ALL.iter().position(|k| *k == r.kind), r.id.clone()));
    out
}

fn row(d: &Doc, spec_ids: &[&str]) -> Option<DocRow> {
    let kind = d.kind?;
    let id = d.id.clone()?;
    let title = d.title.as_deref().unwrap_or_default();
    let mut specs: Vec<String> = if kind == Kind::Sprint { spec_ids.iter().filter(|s| d.text.contains(**s)).map(|s| s.to_string()).collect() } else { vec![] };
    specs.sort();
    Some(DocRow {
        title: title.strip_prefix(&id).map_or(title, |t| t.trim_start_matches(':').trim()).to_string(),
        kind,
        path: d.path.clone(),
        status: d.status.clone().unwrap_or_default(),
        version: d.fm("version").map(str::to_string),
        grey_zones: lint::check(d).blockers.len(),
        rules: d.rules.len(),
        verify: d.verify.len(),
        goal: (kind == Kind::Sprint).then(|| crate::roadmap::sprint_goal(&d.text)).flatten(),
        start: date(d, "start"),
        end: date(d, "end"),
        specs,
        id,
    })
}

/// A frontmatter date, unless it is still a `[?]` placeholder.
fn date(d: &Doc, key: &str) -> Option<String> {
    d.fm(key).map(|v| v.trim_matches('"')).filter(|v| !v.contains("[?]")).map(str::to_string)
}

/// Full-text search over every markdown file of the repo, best match first.
pub fn search(root: &Path, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
    let idx = Index::build(root)?;
    let hits = idx.search(query, limit);
    Ok(hits
        .into_iter()
        .map(|h| {
            let d = idx.docs.get(&h.path);
            SearchHit { id: h.id, kind: d.and_then(|d| d.kind), status: d.and_then(|d| d.status.clone()), title: h.title.unwrap_or_else(|| h.path.clone()), path: h.path, snippet: h.snippet }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use conclave::doc::parse;

    fn doc(kind: &str, id: &str, status: &str, extra: &str, body: &str) -> Doc {
        parse(&format!("docs/{id}.md"), &format!("---\nkind: {kind}\nid: {id}\nstatus: {status}\n{extra}---\n# {id}: Title of {id}\n\n{body}"))
    }

    #[test]
    fn library_lists_documents_in_pipeline_order() {
        let docs = [
            doc("sprint", "SPRINT-0001", "active", "start: 2026-12-01\nend: \"[?]\"\n", "## Specs\n| SPEC-0002 | 3d | backend |\n"),
            doc("spec", "SPEC-0002", "ready", "", ""),
            doc("spec", "SPEC-0003", "draft", "", "## Open questions\n- [ ] Which one?\n"),
            doc("adr", "ADR-0001", "accepted", "version: 1.0.0\n", "## Rules\n- R-0001-1 MUST x\n"),
            doc("idea", "IDEA-0001", "draft", "", ""),
            parse("README.md", "# Readme\n"),
        ];
        let rows = rows(&docs);
        let ids: Vec<_> = rows.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["IDEA-0001", "ADR-0001", "SPEC-0002", "SPEC-0003", "SPRINT-0001"]);
        assert_eq!((rows[1].title.as_str(), rows[1].version.as_deref(), rows[1].rules), ("Title of ADR-0001", Some("1.0.0"), 1));
        assert!(rows[3].grey_zones > 0);
        let sprint = &rows[4];
        assert_eq!((sprint.start.as_deref(), sprint.end.as_deref()), (Some("2026-12-01"), None));
        assert_eq!(sprint.specs, ["SPEC-0002"]);
    }

    #[test]
    fn library_search_finds_documents_and_plain_markdown() {
        let dir = std::env::temp_dir().join(format!("conclave-library-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("docs")).unwrap();
        std::fs::write(dir.join("docs/ADR-0005.md"), "---\nkind: adr\nid: ADR-0005\nstatus: proposed\n---\n# ADR-0005: Auth with Clerk\n\nWebhook signatures are verified.\n").unwrap();
        std::fs::write(dir.join("NOTES.md"), "# Notes\n\nThe webhook retries three times.\n").unwrap();
        let hits = search(&dir, "webhook", 10).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(hits.len(), 2);
        let adr = hits.iter().find(|h| h.id.as_deref() == Some("ADR-0005")).unwrap();
        assert_eq!((adr.kind, adr.status.as_deref()), (Some(Kind::Adr), Some("proposed")));
        assert!(adr.snippet.contains("Webhook"));
        assert!(hits.iter().any(|h| h.id.is_none() && h.path == "NOTES.md"));
    }
}
