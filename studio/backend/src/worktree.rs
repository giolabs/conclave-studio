//! One git worktree and branch per coding task (R-0003-7, BR-4): `SPEC-0003 · T2` for the
//! Backend bot runs on branch `bot/backend/SPEC-0003-t2` in
//! `.conclave/studio/worktrees/backend-SPEC-0003-t2`, never in the PO's working tree.
//!
//! The task → worktree map lives in `.conclave/studio/worktrees.json` (R-0003-6). Git is the
//! truth: entries whose worktree git no longer knows are dropped when the map is read.

use crate::pipeline::Role;
use crate::pipeline::log::studio_dir;
use crate::team;
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Worktree {
    pub role: Role,
    /// The task card id, `SPEC-0003 · T2`.
    pub task: String,
    pub branch: String,
    /// Absolute path of the worktree.
    pub path: String,
}

/// `SPEC-0003 · T2` → `SPEC-0003-t2`. A label that is not a conclave task (`FS-005`, a task
/// of the repo's own tracker) is used as it is, when it is safe in a branch and a path.
fn task_slug(task: &str) -> Result<String> {
    let valid = |s: &str, f: fn(char) -> bool| !s.is_empty() && s.chars().all(f);
    let Some((spec, n)) = task.split_once(" · T") else {
        if valid(task, |c| c.is_ascii_alphanumeric() || c == '-' || c == '_') && !task.starts_with('-') {
            return Ok(task.to_string());
        }
        bail!("`{task}` is not a task id like `SPEC-0003 · T2` or `FS-005`");
    };
    if !valid(spec, |c| c.is_ascii_alphanumeric() || c == '-') || !valid(n, |c| c.is_ascii_digit()) {
        bail!("`{task}` is not a task id like `SPEC-0003 · T2`");
    }
    Ok(format!("{spec}-t{n}"))
}

/// The branch a bot works on for a task.
pub fn branch_for(role: Role, task: &str) -> Result<String> {
    Ok(format!("bot/{}/{}", team::key(role), task_slug(task)?))
}

pub(crate) fn base_ref(branch: &str) -> String {
    format!("refs/conclave/task-bases/{branch}")
}

fn worktrees_dir(root: &Path) -> Result<PathBuf> {
    Ok(studio_dir(root)?.join("worktrees"))
}

fn map_path(root: &Path) -> Result<PathBuf> {
    Ok(studio_dir(root)?.join("worktrees.json"))
}

pub(crate) fn git(root: &Path, args: &[&str]) -> Result<String> {
    let out = Command::new("git").arg("-C").arg(root).args(args).output().context("run git")?;
    if !out.status.success() {
        bail!("git {}: {}", args.join(" "), String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Paths of every worktree git knows for this repo.
fn git_worktrees(root: &Path) -> Result<Vec<PathBuf>> {
    let out = git(root, &["worktree", "list", "--porcelain"])?;
    Ok(out.lines().filter_map(|l| l.strip_prefix("worktree ")).map(PathBuf::from).collect())
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

fn read_map(root: &Path) -> Result<Vec<Worktree>> {
    let path = map_path(root)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).with_context(|| format!("parse {}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e).with_context(|| format!("read {}", path.display())),
    }
}

fn write_map(root: &Path, map: &[Worktree]) -> Result<()> {
    let path = map_path(root)?;
    let text = serde_json::to_string_pretty(map).context("serialize the worktree map")?;
    std::fs::write(&path, text + "\n").with_context(|| format!("write {}", path.display()))
}

/// The bots' worktrees that still exist.
pub fn list(root: &Path) -> Result<Vec<Worktree>> {
    let known = git_worktrees(root)?;
    let map = read_map(root)?;
    let live: Vec<Worktree> = map.iter().filter(|w| known.iter().any(|k| same_path(k, Path::new(&w.path)))).cloned().collect();
    if live.len() != map.len() {
        write_map(root, &live)?;
    }
    Ok(live)
}

/// A new worktree needs a committed base, even if the working folder has files.
pub fn has_commit(root: &Path) -> Result<bool> {
    let output = Command::new("git").arg("-C").arg(root)
        .args(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
        .output().context("run git")?;
    Ok(output.status.success())
}

pub fn initialize_if_needed(root: &Path) -> Result<()> {
    if git(root, &["rev-parse", "--show-toplevel"]).is_err() {
        ensure!(!root.join(".git").exists(), "Git could not open the existing repository.");
        git(root, &["init"])?;
    }
    Ok(())
}

pub fn initial_files(root: &Path) -> Result<Vec<String>> {
    ensure!(git(root, &["rev-parse", "--show-prefix"])?.trim().is_empty(), "Open the Git repository root to create its first commit.");
    ensure!(!has_commit(root)?, "This repository already has a Git commit.");
    let names = git(root, &["ls-files", "--cached", "--others", "--exclude-standard", "-z"])?;
    Ok(names.split_terminator('\0').filter(|name| {
        std::fs::symlink_metadata(root.join(name)).is_ok_and(|meta| meta.is_file() || meta.is_symlink())
    }).map(str::to_owned).collect::<BTreeSet<_>>().into_iter().collect())
}

pub fn initial_commit(root: &Path, files: &[String], message: &str) -> Result<()> {
    let candidates: BTreeSet<_> = initial_files(root)?.into_iter().collect();
    let selected: BTreeSet<_> = files.iter().map(String::as_str).collect();
    ensure!(!selected.is_empty() && selected.iter().all(|file| candidates.contains(*file)), "Select files from the latest list.");
    ensure!(!message.trim().is_empty(), "Write a commit message.");
    git(root, &["var", "GIT_AUTHOR_IDENT"])?;
    git(root, &["var", "GIT_COMMITTER_IDENT"])?;
    let staged = git(root, &["diff", "--cached", "--name-only", "-z"])?;
    ensure!(staged.split_terminator('\0').all(|name| selected.contains(name)),
        "Some files are already staged. Include them in your selection or unstage them in Git.");
    let mut add = vec!["--literal-pathspecs", "add", "--"];
    add.extend(selected.iter().copied());
    git(root, &add)?;
    let staged = git(root, &["diff", "--cached", "--name-only", "-z"])?;
    ensure!(selected == staged.split_terminator('\0').collect(), "Git staging changed. Review your selection and try again.");
    ensure!(!has_commit(root)?, "This repository already has a Git commit.");
    let mut commit = vec!["--literal-pathspecs", "commit", "--only", "-m", message.trim(), "--"];
    commit.extend(selected.iter().copied());
    git(root, &commit)?;
    Ok(())
}

/// The worktree for a bot's task, created from `HEAD` the first time. Reuses the branch if it
/// already exists (a run that was stopped and started again).
pub fn ensure(root: &Path, role: Role, task: &str) -> Result<Worktree> {
    if !role.implements_tasks() {
        bail!("{} does not write code, so it gets no worktree", team::key(role));
    }
    let mut map = list(root)?;
    if let Some(w) = map.iter().find(|w| w.role == role && w.task == task) {
        return Ok(w.clone());
    }
    let branch = branch_for(role, task)?;
    let path = worktrees_dir(root)?.join(format!("{}-{}", team::key(role), task_slug(task)?));
    let path_str = path.to_str().context("worktree path is not UTF-8")?;
    let exists = !git(root, &["branch", "--list", &branch])?.trim().is_empty();
    if exists {
        git(root, &["worktree", "add", path_str, &branch])?;
    } else {
        let base = git(root, &["rev-parse", "--verify", "HEAD^{commit}"])?;
        let base = base.trim();
        git(root, &["update-ref", &base_ref(&branch), base])?;
        git(root, &["worktree", "add", "-b", &branch, path_str, base])?;
    }
    let w = Worktree { role, task: task.to_string(), branch, path: path_str.to_string() };
    map.push(w.clone());
    write_map(root, &map)?;
    Ok(w)
}

/// Remove a task's worktree. The branch stays: it holds the bot's commits and its PR.
/// Fails, and keeps the worktree, when it has uncommitted changes.
pub fn remove(root: &Path, role: Role, task: &str) -> Result<()> {
    let mut map = list(root)?;
    let i = map.iter().position(|w| w.role == role && w.task == task).with_context(|| format!("no worktree for {} on {task}", team::key(role)))?;
    git(root, &["worktree", "remove", &map[i].path])?;
    map.remove(i);
    write_map(root, &map)
}
