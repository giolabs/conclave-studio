//! Document detail: the parsed document, its status steps and its versions from git history.
//! Git runs as a local subprocess; Studio opens no sockets (R-0003-8).

use crate::impact::{self, Impact};
use crate::inbox::find;
use crate::scrum;
use anyhow::{Context, Result, bail};
use conclave::doc::{Doc, Kind, split_frontmatter};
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
    /// `None` for a document another tool owns, such as the Scrum plugin's ADRs and stories.
    pub kind: Option<Kind>,
    /// Who owns a document Studio only shows (`scrum`): nothing in it is accepted or answered here.
    pub owner: Option<String>,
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
    let Some(kind) = d.kind else {
        return read_only(root, d, source);
    };
    let report = lint::check(d);
    let mut verify = d.verify.clone();
    if let Some(command) = conclave::architecture::verify_command(d)
        && !verify.contains(&command)
    {
        verify.push(command);
    }
    Ok(DocumentView {
        kind: Some(kind),
        owner: None,
        steps: valid_statuses(kind).iter().map(|s| s.to_string()).collect(),
        version: d.fm("version").map(str::to_string),
        questions: grey::questions(&source),
        verify,
        grey_zones: report.blockers.len(),
        errors: report.errors,
        impact: impact::of(&idx, d),
        ..base(root, d, source)?
    })
}

/// Who owns a file that carries an id but no conclave kind, when Studio does not.
pub const OTHER_OWNER: &str = "other";

/// A document Studio shows but does not own: the Scrum plugin's ADRs and stories, or any other
/// file with an id (an archived ADR). It has no conclave kind, so there is nothing to lint,
/// answer or accept here.
fn read_only(root: &Path, d: &Doc, source: String) -> Result<DocumentView> {
    let (owner, steps) = match scrum::steps(&d.path) {
        Some(steps) => (scrum::OWNER, steps.iter().map(|s| s.to_string()).collect()),
        None => (OTHER_OWNER, vec![]),
    };
    Ok(DocumentView { owner: Some(owner.to_string()), steps, ..base(root, d, source)? })
}

/// What every document shows: id, title, status, body and history.
fn base(root: &Path, d: &Doc, source: String) -> Result<DocumentView> {
    let id = d.id.clone().unwrap_or_default();
    let title = d.title.as_deref().or(d.fm("title")).unwrap_or_default();
    Ok(DocumentView {
        title: title.strip_prefix(&id).map_or(title, |t| t.trim_start_matches(':').trim()).to_string(),
        id,
        kind: None,
        owner: None,
        path: d.path.clone(),
        status: d.status.clone().or_else(|| d.fm("status").map(str::to_string)).unwrap_or_default(),
        steps: vec![],
        version: None,
        body: split_frontmatter(&source).1.to_string(),
        questions: vec![],
        verify: vec![],
        errors: vec![],
        grey_zones: 0,
        versions: versions(root, &d.path)?,
        impact: vec![],
        source,
    })
}

/// Commits that touched `path`, newest first.
pub fn versions(root: &Path, path: &str) -> Result<Vec<Version>> {
    if !root.join(".git").exists() || !has_commits(root)? {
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

/// Whether the repo has a first commit: a fresh `git init` has none, and `git log` fails there.
fn has_commits(root: &Path) -> Result<bool> {
    let o = Command::new("git").args(["rev-parse", "--quiet", "--verify", "HEAD"]).current_dir(root).output().context("could not run git")?;
    Ok(o.status.success())
}

/// Unified diff of `path` between `commit` and the file on disk.
pub fn diff(root: &Path, path: &str, commit: &str) -> Result<String> {
    if !commit.chars().all(|c| c.is_ascii_hexdigit()) || commit.is_empty() {
        bail!("`{commit}` is not a commit id");
    }
    git(root, &["diff", "--no-color", commit, "--", path])
}

#[cfg(any(feature = "app", feature = "electron"))]
pub(crate) fn branch(root: &Path) -> Option<String> {
    git(root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .or_else(|_| git(root, &["rev-parse", "--short", "HEAD"]))
        .ok()
        .map(|branch| branch.trim().to_owned())
}

fn git(root: &Path, args: &[&str]) -> Result<String> {
    let o = Command::new("git").args(args).current_dir(root).output().context("could not run git")?;
    if !o.status.success() {
        bail!("git {} failed: {}", args.join(" "), String::from_utf8_lossy(&o.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}
