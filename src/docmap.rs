//! A map of every markdown file in a repository: which ones Conclave reads, which ones it
//! found but does not read yet, and which ones it skips on purpose. It also scores whether
//! the repo says enough about the product to start planning.
//!
//! The map exists so a document is never silently ignored: every file lands in a group with
//! the reason it is there.

use crate::doc::{self, Kind};
use crate::{detect, index};
use anyhow::Result;
use serde::Serialize;
use std::path::Path;

/// Where the discovery writes its documents.
pub const PRODUCT_DIR: &str = "docs/product";
/// The product documents a discovery writes, in the order it writes them.
pub const PRODUCT_DOCS: [&str; 6] = ["discovery.md", "mvp-manifesto.md", "tech-stack.md", "model.md", "business-logic.md", "scrum.md"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Group {
    /// Conclave reads it: a conclave document, a product document or context for the bots.
    Read,
    /// Found, but nothing in Conclave reads it yet.
    Unread,
    /// Skipped on purpose: templates, licenses, changelogs.
    Skipped,
}

#[derive(Debug, Clone, Serialize)]
pub struct MapFile {
    pub path: String,
    pub group: Group,
    /// Why the file is in its group, in a few words.
    pub why: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Layout {
    pub name: &'static str,
    pub found: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Done,
    Partial,
    Missing,
}

#[derive(Debug, Clone, Serialize)]
pub struct Check {
    pub key: &'static str,
    pub label: &'static str,
    pub state: State,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocMap {
    pub files: Vec<MapFile>,
    pub layouts: Vec<Layout>,
    pub checks: Vec<Check>,
    /// Checks that are done.
    pub score: usize,
    /// Enough is written down to plan without a discovery.
    pub ready: bool,
}

/// Checks that must be done before the repo counts as ready to plan.
pub const READY_SCORE: usize = 4;

/// A parsed markdown file with the facts the map needs.
struct Found {
    doc: doc::Doc,
    words: usize,
}

/// Map `root`.
pub fn map(root: &Path) -> Result<DocMap> {
    let found = read_all(root);
    let files = found.iter().map(|f| classify(&f.doc)).collect();
    let layouts = layouts(root);
    let checks = checks(root, &found);
    let score = checks.iter().filter(|c| c.state == State::Done).count();
    Ok(DocMap { files, layouts, checks, score, ready: score >= READY_SCORE })
}

fn read_all(root: &Path) -> Vec<Found> {
    let mut out = Vec::new();
    for p in index::markdown_files(root) {
        let rel = p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/");
        // A file that is not UTF-8 is still listed, with nothing parsed out of it.
        let raw = std::fs::read_to_string(&p).unwrap_or_default();
        let doc = doc::parse(&rel, &raw);
        let words = prose_words(&doc.text);
        out.push(Found { doc, words });
    }
    out
}

/// Words of prose: headings, code blocks, tables and badges don't count.
fn prose_words(text: &str) -> usize {
    let mut fence = false;
    let mut n = 0;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("```") {
            fence = !fence;
            continue;
        }
        if fence || t.starts_with('#') || t.starts_with('|') || t.starts_with("[![") || t.starts_with("<") {
            continue;
        }
        n += t.split_whitespace().count();
    }
    n
}

const CONTEXT_FILES: &[&str] = &["README.md", "CLAUDE.md", "AGENTS.md", ".claude/CLAUDE.md"];
const SKIPPED_NAMES: &[&str] = &["CHANGELOG.md", "LICENSE.md", "CODE_OF_CONDUCT.md", "CONTRIBUTING.md", "SECURITY.md", "SUPPORT.md"];

fn file(doc: &doc::Doc, group: Group, why: &str) -> MapFile {
    MapFile { path: doc.path.clone(), group, why: why.to_string() }
}

/// The group of one file and the reason.
fn classify(d: &doc::Doc) -> MapFile {
    let path = d.path.as_str();
    let name = path.rsplit('/').next().unwrap_or(path);
    if let (Some(kind), Some(_)) = (d.kind, &d.id) {
        return file(d, Group::Read, &format!("conclave {}", kind.as_str()));
    }
    if path.starts_with(&format!("{PRODUCT_DIR}/")) && PRODUCT_DOCS.contains(&name) {
        return file(d, Group::Read, "Product document from a discovery");
    }
    if CONTEXT_FILES.contains(&path) || path.starts_with(".claude/rules/") {
        return file(d, Group::Read, "Context the bots read first");
    }
    if path.starts_with(".github/") {
        return file(d, Group::Skipped, "Issue and pull request templates");
    }
    if SKIPPED_NAMES.iter().any(|s| s.eq_ignore_ascii_case(name)) {
        return file(d, Group::Skipped, "Not about the product");
    }
    if path.starts_with(".claude/") {
        return file(d, Group::Skipped, "Claude Code commands and agents");
    }
    file(d, Group::Unread, unread_reason(path))
}

/// Why a file nothing reads yet was found: the layout it belongs to, if any.
fn unread_reason(path: &str) -> &'static str {
    if path.starts_with("openspec/") {
        "OpenSpec file: conclave exports here, the board does not read it"
    } else if path.starts_with(".specify/") || path.starts_with("specs/") {
        "Spec Kit file: conclave exports here, the board does not read it"
    } else if path.starts_with(".planning/") {
        "GSD file: conclave exports here, the board does not read it"
    } else if path.starts_with("conclave/") {
        "Scrum Conclave plugin layout"
    } else if path.starts_with("docs/") {
        "Markdown with no conclave frontmatter"
    } else {
        "Outside docs/, no known layout"
    }
}

/// The documentation layouts looked for, and whether each one is there.
fn layouts(root: &Path) -> Vec<Layout> {
    let dir = |p: &str| root.join(p).is_dir();
    let product = PRODUCT_DOCS.iter().any(|f| root.join(PRODUCT_DIR).join(f).is_file());
    vec![
        Layout { name: "OpenSpec", found: dir("openspec") },
        Layout { name: "Spec Kit", found: dir(".specify") },
        Layout { name: "GSD", found: dir(".planning") },
        Layout { name: "conclave docs/", found: root.join(crate::config::CONFIG_FILE).is_file() },
        Layout { name: "Scrum conclave/", found: dir("conclave/sprints") || dir("conclave/product") },
        Layout { name: "Product docs", found: product },
    ]
}

/// Facts about the repo the six checks read.
struct Facts<'a> {
    found: &'a [Found],
    product: Vec<&'a str>,
    stack: Vec<String>,
    readme_words: usize,
}

impl Facts<'_> {
    fn has_product(&self, name: &str) -> bool {
        self.product.contains(&name)
    }
    fn count(&self, kind: Kind) -> usize {
        self.found.iter().filter(|f| f.doc.kind == Some(kind) && f.doc.id.is_some()).count()
    }
    fn any_path(&self, test: impl Fn(&str) -> bool) -> bool {
        self.found.iter().any(|f| test(&f.doc.path))
    }
}

fn check(key: &'static str, label: &'static str, state: State, detail: impl Into<String>) -> Check {
    Check { key, label, state, detail: detail.into() }
}

fn checks(root: &Path, found: &[Found]) -> Vec<Check> {
    let product = found
        .iter()
        .filter_map(|f| f.doc.path.strip_prefix(&format!("{PRODUCT_DIR}/")).map(|n| n.to_string()))
        .filter_map(|n| PRODUCT_DOCS.iter().copied().find(|d| *d == n))
        .collect();
    let readme_words = found.iter().find(|f| f.doc.path == "README.md").map_or(0, |f| f.words);
    let facts = Facts { found, product, stack: detect::run(root).stack, readme_words };
    vec![product_check(&facts), users_check(&facts), scope_check(&facts), tech_check(&facts), model_check(root, &facts), plan_check(&facts)]
}

/// README prose long enough to say what the product is.
const README_WORDS_DONE: usize = 120;
const README_WORDS_PARTIAL: usize = 12;

fn product_check(f: &Facts) -> Check {
    let label = "What the product is";
    if f.has_product("discovery.md") || f.has_product("mvp-manifesto.md") || f.count(Kind::Idea) > 0 {
        return check("product", label, State::Done, "Written in the product docs or an idea");
    }
    if f.readme_words >= README_WORDS_DONE || f.any_path(|p| p == "openspec/project.md") {
        return check("product", label, State::Done, "Described in the README");
    }
    if f.readme_words >= README_WORDS_PARTIAL {
        return check("product", label, State::Partial, format!("README.md has {} words about it", f.readme_words));
    }
    check("product", label, State::Missing, "Nothing says what the product is")
}

fn users_check(f: &Facts) -> Check {
    let label = "Who it is for";
    if f.has_product("discovery.md") {
        return check("users", label, State::Done, "Ideal customer in discovery.md");
    }
    if f.count(Kind::Idea) > 0 {
        return check("users", label, State::Partial, "Ideas name users, no customer profile");
    }
    check("users", label, State::Missing, "No users or customers described")
}

fn scope_check(f: &Facts) -> Check {
    let label = "MVP scope";
    if f.has_product("mvp-manifesto.md") {
        return check("scope", label, State::Done, "Launch agreement in mvp-manifesto.md");
    }
    if f.count(Kind::Spec) > 0 || f.any_path(|p| p.starts_with("openspec/specs/") || p.starts_with("specs/")) {
        return check("scope", label, State::Partial, "Specs exist, no launch agreement");
    }
    check("scope", label, State::Missing, "Nothing says what launch day includes")
}

fn tech_check(f: &Facts) -> Check {
    let label = "Tech decisions";
    let adrs = f.count(Kind::Adr) + f.found.iter().filter(|x| x.doc.path.starts_with("conclave/product/adr/")).count();
    if f.has_product("tech-stack.md") || adrs > 0 {
        return check("tech", label, State::Done, format!("{adrs} ADRs written down"));
    }
    if !f.stack.is_empty() {
        return check("tech", label, State::Partial, format!("{} found in code, no ADRs", f.stack.join(", ")));
    }
    check("tech", label, State::Missing, "No stack and no decisions")
}

fn model_check(root: &Path, f: &Facts) -> Check {
    let label = "Data model";
    if f.has_product("model.md") {
        return check("model", label, State::Done, "Entities and relations in model.md");
    }
    let schema = ["prisma/schema.prisma", "schema.prisma", "db/schema.rb", "migrations", "db/migrations", "supabase/migrations"];
    if let Some(s) = schema.iter().find(|s| root.join(s).exists()) {
        return check("model", label, State::Partial, format!("{s} in code, not written down"));
    }
    check("model", label, State::Missing, "No model or entities written down")
}

fn plan_check(f: &Facts) -> Check {
    let label = "Work plan";
    if f.has_product("scrum.md") || f.count(Kind::Sprint) > 0 || f.any_path(|p| p.starts_with("conclave/sprints/") || p.starts_with(".planning/")) {
        return check("plan", label, State::Done, "Epics or sprints written down");
    }
    if f.count(Kind::Spec) > 0 {
        return check("plan", label, State::Partial, "Specs with tasks, no sprints");
    }
    check("plan", label, State::Missing, "No epics, sprints or tasks")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh directory per test, named after it so parallel tests don't share one.
    fn scratch(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("conclave-map-{name}-{}", std::process::id()));
        if d.exists() {
            std::fs::remove_dir_all(&d).unwrap();
        }
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn write(root: &Path, path: &str, body: &str) {
        let p = root.join(path);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, body).unwrap();
    }

    fn group_of<'a>(m: &'a DocMap, path: &str) -> &'a MapFile {
        m.files.iter().find(|f| f.path == path).unwrap_or_else(|| panic!("{path} not mapped"))
    }

    #[test]
    fn every_markdown_file_lands_in_a_group_with_a_reason() {
        let dir = scratch("groups");
        let root = dir.as_path();
        write(root, "README.md", "# vetbook\n\nBooking for vet clinics.\n");
        write(root, "CLAUDE.md", "Run npm test.\n");
        write(root, "docs/notes/clinics.md", "Clinics we talked to.\n");
        write(root, "wiki/flow.md", "Booking flow.\n");
        write(root, ".github/ISSUE_TEMPLATE/bug.md", "Bug\n");
        write(root, "CHANGELOG.md", "## 0.1\n");
        write(root, "conclave/sprints/SPRINT-000/meta.md", "# Sprint 0\n");
        write(root, "docs/adr/ADR-0001-x.md", "---\nid: ADR-0001\nkind: adr\nstatus: proposed\n---\n# X\n");
        let m = map(root).unwrap();
        assert_eq!(m.files.len(), 8);
        assert_eq!(group_of(&m, "README.md").group, Group::Read);
        assert_eq!(group_of(&m, "docs/adr/ADR-0001-x.md").why, "conclave adr");
        assert_eq!(group_of(&m, "docs/notes/clinics.md").group, Group::Unread);
        assert_eq!(group_of(&m, "wiki/flow.md").why, "Outside docs/, no known layout");
        assert_eq!(group_of(&m, "conclave/sprints/SPRINT-000/meta.md").why, "Scrum Conclave plugin layout");
        assert_eq!(group_of(&m, ".github/ISSUE_TEMPLATE/bug.md").group, Group::Skipped);
        assert_eq!(group_of(&m, "CHANGELOG.md").group, Group::Skipped);
        assert!(m.layouts.iter().any(|l| l.name == "Scrum conclave/" && l.found));
    }

    #[test]
    fn a_repo_with_a_one_line_readme_is_not_ready() {
        let dir = scratch("thin");
        write(dir.as_path(), "README.md", "# vetbook\n\nOnline booking for small vet clinics in Uruguay.\n");
        write(dir.as_path(), "package.json", "{}");
        let m = map(dir.as_path()).unwrap();
        let state = |k: &str| m.checks.iter().find(|c| c.key == k).unwrap().state;
        assert_eq!(state("product"), State::Missing);
        assert_eq!(state("tech"), State::Partial);
        assert_eq!(m.score, 0);
        assert!(!m.ready);
    }

    #[test]
    fn a_finished_discovery_makes_the_repo_ready() {
        let dir = scratch("done");
        for d in PRODUCT_DOCS {
            write(dir.as_path(), &format!("{PRODUCT_DIR}/{d}"), "# Doc\n\nText.\n");
        }
        let m = map(dir.as_path()).unwrap();
        assert_eq!(m.score, 6);
        assert!(m.ready);
        assert!(m.files.iter().all(|f| f.group == Group::Read));
    }
}
