//! Document detail: the parsed document, its status steps and its versions from git history.
//! Git runs as a local subprocess; Studio opens no sockets (R-0003-8).

use crate::impact::{self, Impact};
use crate::inbox::find;
use anyhow::{Context, Result, bail};
use conclave::doc::{Kind, split_frontmatter};
use conclave::grey::{self, Question};
use conclave::index::Index;
use conclave::lint::{self, valid_statuses};
use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Version {
    pub commit: String,
    pub date: String,
    pub subject: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DocumentView {
    pub id: String,
    pub kind: Kind,
    pub path: String,
    pub title: String,
    pub status: String,
    /// The statuses of this kind, in order, for the status steps.
    pub steps: Vec<String>,
    pub version: Option<String>,
    /// The file as it is on disk.
    pub source: String,
    /// The markdown after the frontmatter, for the rendered view.
    pub body: String,
    pub questions: Vec<Question>,
    pub verify: Vec<String>,
    pub errors: Vec<String>,
    pub grey_zones: usize,
    /// Newest first. Empty when the repo has no git history for the file.
    pub versions: Vec<Version>,
    /// What accepting changes ("If you accept"). Empty when it is not waiting for that.
    pub impact: Vec<Impact>,
}

pub fn view(root: &Path, id: &str) -> Result<DocumentView> {
    let idx = Index::build(root)?;
    let d = find(&idx, id)?;
    let source = std::fs::read_to_string(root.join(&d.path)).with_context(|| format!("cannot read {}", d.path))?;
    let kind = d.kind.context("the document has no kind")?;
    let report = lint::check(d);
    let id = d.id.clone().unwrap_or_default();
    let title = d.title.as_deref().unwrap_or_default();
    Ok(DocumentView {
        title: title.strip_prefix(&id).map_or(title, |t| t.trim_start_matches(':').trim()).to_string(),
        id,
        kind,
        path: d.path.clone(),
        status: d.status.clone().unwrap_or_default(),
        steps: valid_statuses(kind).iter().map(|s| s.to_string()).collect(),
        version: d.fm("version").map(str::to_string),
        body: split_frontmatter(&source).1.to_string(),
        questions: grey::questions(&source),
        verify: d.verify.clone(),
        grey_zones: report.blockers.len(),
        errors: report.errors,
        versions: versions(root, &d.path)?,
        impact: impact::of(&idx, d),
        source,
    })
}

/// Commits that touched `path`, newest first.
pub fn versions(root: &Path, path: &str) -> Result<Vec<Version>> {
    if !root.join(".git").exists() {
        return Ok(vec![]);
    }
    let out = git(root, &["log", "--follow", "--format=%h%x09%ad%x09%s", "--date=short", "--", path])?;
    Ok(out
        .lines()
        .filter_map(|l| {
            let mut parts = l.splitn(3, '\t');
            Some(Version { commit: parts.next()?.to_string(), date: parts.next()?.to_string(), subject: parts.next().unwrap_or_default().to_string() })
        })
        .collect())
}

/// Unified diff of `path` between `commit` and the file on disk.
pub fn diff(root: &Path, path: &str, commit: &str) -> Result<String> {
    if !commit.chars().all(|c| c.is_ascii_hexdigit()) || commit.is_empty() {
        bail!("`{commit}` is not a commit id");
    }
    git(root, &["diff", "--no-color", commit, "--", path])
}

fn git(root: &Path, args: &[&str]) -> Result<String> {
    let o = Command::new("git").args(args).current_dir(root).output().context("could not run git")?;
    if !o.status.success() {
        bail!("git {} failed: {}", args.join(" "), String::from_utf8_lossy(&o.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}
