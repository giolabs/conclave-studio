//! Converting a project's documents to conclave documents when it opens.
//!
//! `scan` runs in the background after a project opens: it reads which document formats the
//! repo uses and what each one becomes. Formats with a converter (today the Scrum Conclave
//! plugin, `conclave import scrum`) are offered for conversion; the rest stay as context the
//! bots read. `run` does the conversion the PO confirmed, file by file, reporting progress.
//! Only `scan` and `run` read or write the repo; the dismissal lives in `.conclave/studio/`.

use crate::scrum;
use anyhow::{Context, Result};
use conclave::config::Config;
use conclave::doc;
use conclave::import::{self, Converted};
use conclave::lint;
use serde::Serialize;
use std::path::Path;

/// Present when the PO chose "Don't ask again" for this project.
const DISMISSED: &str = ".conclave/studio/convert-dismissed";

/// What Studio does with a format it found.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Plan {
    /// A converter exists: offered in the dialog.
    Convert,
    /// Read by the bots as it is; no converter yet.
    Context,
    /// Agent rules: read, never rewritten.
    Keep,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Count {
    pub label: &'static str,
    pub n: usize,
}

/// One document format found in the repo.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Found {
    /// `scrum`, `openspec`, `spec_kit`, `gsd`, `adr_folder`, `mvp_idea`, `agent_rules`.
    pub format: &'static str,
    /// Where it lives, as the PO would look for it.
    pub path: String,
    pub counts: Vec<Count>,
    pub plan: Plan,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Scan {
    pub found: Vec<Found>,
    /// Documents a conversion would write now (not imported before).
    pub pending: usize,
    /// Grey zones those documents would carry.
    pub grey_zones: usize,
    /// Why the conversion can't run, when it can't (an id already in use, say).
    pub blocked: Option<String>,
    pub dismissed: bool,
    /// Show the dialog: something to convert, nothing blocking, not dismissed.
    pub offer: bool,
}

/// Read the repo's document formats. Writes nothing.
pub fn scan(root: &Path) -> Result<Scan> {
    let mut found = other_formats(root);
    let (mut pending, mut grey_zones, mut blocked) = (0, 0, None);
    if import::detected(root) {
        match scrum_plan(root) {
            Ok(planned) => {
                let todo: Vec<&Converted> = planned.iter().filter(|c| !c.exists).collect();
                pending = todo.len();
                grey_zones = todo.iter().map(|c| grey_zones_of(c)).sum();
                found.insert(0, scrum_found(&planned));
            }
            Err(e) => blocked = Some(format!("{e:#}")),
        }
    }
    let dismissed = root.join(DISMISSED).exists();
    Ok(Scan { offer: pending > 0 && blocked.is_none() && !dismissed, found, pending, grey_zones, blocked, dismissed })
}

/// "Don't ask again" for this project.
pub fn dismiss(root: &Path) -> Result<()> {
    let path = root.join(DISMISSED);
    std::fs::create_dir_all(path.parent().context("no folder")?)?;
    std::fs::write(&path, "The PO turned off the offer to convert this project's documents.\n").with_context(|| format!("cannot write {DISMISSED}"))
}

/// One step of a conversion, as the progress screen shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum Progress {
    Branch { name: Option<String> },
    File { done: usize, total: usize, from: String, to: String, id: String, grey_zones: usize },
    Checked { documents: usize, errors: usize, grey_zones: usize },
}

/// Convert the Scrum plugin's documents: switch to the import branch, write each document not
/// imported before, then lint what was written. The caller closes and reopens the project.
pub fn run(root: &Path, report: &mut dyn FnMut(Progress)) -> Result<Progress> {
    let todo: Vec<Converted> = scrum_plan(root)?.into_iter().filter(|c| !c.exists).collect();
    let name = if root.join(".git").exists() { Some(scrum::switch_to_import_branch(root)?) } else { None };
    report(Progress::Branch { name });
    let (mut errors, mut grey) = (0, 0);
    for (i, c) in todo.iter().enumerate() {
        import::write_one(root, c)?;
        let r = lint::check(&doc::parse(&c.to, &c.content));
        errors += r.errors.len();
        grey += r.blockers.len();
        report(Progress::File { done: i + 1, total: todo.len(), from: c.from.clone(), to: c.to.clone(), id: c.id.clone(), grey_zones: r.blockers.len() });
    }
    conclave::index::Index::build(root)?.save(root)?;
    let checked = Progress::Checked { documents: todo.len(), errors, grey_zones: grey };
    report(checked.clone());
    Ok(checked)
}

/// The import's plan, with conclave's default folders in a repo that has no config yet.
fn scrum_plan(root: &Path) -> Result<Vec<Converted>> {
    let cfg = if root.join(conclave::config::CONFIG_FILE).exists() { Config::load(root)? } else { Config::defaults("none", vec![]) };
    import::plan(root, &cfg)
}

fn grey_zones_of(c: &Converted) -> usize {
    lint::check(&doc::parse(&c.to, &c.content)).blockers.len()
}

fn scrum_found(planned: &[Converted]) -> Found {
    let n = |k: doc::Kind| planned.iter().filter(|c| c.kind == k).count();
    let counts = vec![Count { label: "ADRs", n: n(doc::Kind::Adr) }, Count { label: "stories", n: n(doc::Kind::Spec) }, Count { label: "sprints", n: n(doc::Kind::Sprint) }];
    Found { format: "scrum", path: "conclave/".into(), counts, plan: Plan::Convert }
}

/// Formats without a converter yet, and the files the bots read as they are.
fn other_formats(root: &Path) -> Vec<Found> {
    let mut out = vec![];
    let mut dir = |format: &'static str, path: &str, label: &'static str| {
        let n = markdown_in(&root.join(path), 4);
        if n > 0 {
            out.push(Found { format, path: format!("{path}/"), counts: vec![Count { label, n }], plan: Plan::Context });
        }
    };
    dir("openspec", "openspec", "specs and changes");
    dir("spec_kit", ".specify", "files");
    dir("gsd", ".planning", "planning files");
    for path in ["docs/decisions", "docs/architecture/decisions", "doc/architecture/decisions", "adr"] {
        dir("adr_folder", path, "ADRs");
    }
    let product = ["discovery", "mvp-manifesto", "tech-stack", "model", "business-logic", "scrum"].iter().filter(|f| root.join(format!("docs/{f}.md")).is_file()).count();
    if product > 0 {
        out.push(Found { format: "mvp_idea", path: "docs/".into(), counts: vec![Count { label: "product docs", n: product }], plan: Plan::Context });
    }
    let rules: Vec<&str> = ["CLAUDE.md", "AGENTS.md"].into_iter().filter(|f| root.join(f).is_file()).collect();
    if !rules.is_empty() {
        out.push(Found { format: "agent_rules", path: rules.join(", "), counts: vec![Count { label: "files", n: rules.len() }], plan: Plan::Keep });
    }
    out
}

/// Markdown files under `dir`, `depth` folders deep at most.
fn markdown_in(dir: &Path, depth: usize) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    rd.flatten()
        .map(|e| {
            let p = e.path();
            if p.is_dir() && depth > 0 {
                markdown_in(&p, depth - 1)
            } else {
                usize::from(p.extension().is_some_and(|x| x == "md"))
            }
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct Repo(PathBuf);

    impl Drop for Repo {
        fn drop(&mut self) {
            if let Err(e) = std::fs::remove_dir_all(&self.0) {
                panic!("cannot remove {}: {e}", self.0.display());
            }
        }
    }

    fn repo(name: &str, files: &[(&str, &str)]) -> Repo {
        let root = std::env::temp_dir().join(format!("conclave-convert-{name}-{}", std::process::id()));
        for (path, body) in files {
            std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            std::fs::write(root.join(path), body).unwrap();
        }
        Repo(root)
    }

    const ADR: &str = "---\nid: \"ADR-001\"\ntitle: \"Stack\"\nstatus: proposed\n---\n# ADR-001: Stack\n\n## Decision\n\nRust.\n";

    #[test]
    fn scan_offers_the_scrum_plugin_and_lists_the_rest_as_context() {
        let r = repo("scan", &[("conclave/product/adr/ADR-001-stack.md", ADR), ("docs/discovery.md", "# D\n"), ("openspec/specs/auth/spec.md", "# A\n"), ("CLAUDE.md", "# R\n")]);
        let s = scan(&r.0).unwrap();
        let formats: Vec<_> = s.found.iter().map(|f| (f.format, f.plan)).collect();
        assert_eq!(formats, [("scrum", Plan::Convert), ("openspec", Plan::Context), ("mvp_idea", Plan::Context), ("agent_rules", Plan::Keep)]);
        assert_eq!((s.pending, s.offer, s.dismissed), (1, true, false));
        assert!(s.grey_zones > 0);
    }

    #[test]
    fn run_reports_each_file_and_a_second_scan_has_nothing_left() {
        let r = repo("run", &[("conclave/product/adr/ADR-001-stack.md", ADR)]);
        let mut seen = vec![];
        let done = run(&r.0, &mut |p| seen.push(p)).unwrap();
        assert!(matches!(seen[0], Progress::Branch { name: None }));
        assert!(matches!(&seen[1], Progress::File { done: 1, total: 1, id, .. } if id == "ADR-0001"));
        assert!(matches!(done, Progress::Checked { documents: 1, errors: 0, .. }));
        let again = scan(&r.0).unwrap();
        assert_eq!((again.pending, again.offer), (0, false));
    }

    #[test]
    fn dismissing_stops_the_offer() {
        let r = repo("dismiss", &[("conclave/product/adr/ADR-001-stack.md", ADR)]);
        dismiss(&r.0).unwrap();
        let s = scan(&r.0).unwrap();
        assert_eq!((s.pending, s.offer, s.dismissed), (1, false, true));
    }
}
