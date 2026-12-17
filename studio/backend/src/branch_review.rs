//! Read the committed changes for one task, using the base saved when its branch was created.

use crate::{pipeline::Role, worktree};
use anyhow::{Context, Result, bail, ensure};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
pub struct ChangedFile {
    path: String,
    previous_path: Option<String>,
    status: String,
}

#[derive(Debug, Serialize)]
pub struct Review {
    pub branch: String,
    pub base: String,
    pub head: String,
    pub recorded_base: bool,
    pub files: Vec<ChangedFile>,
}

pub fn base_ref(branch: &str) -> String {
    format!("refs/conclave/task-bases/{branch}")
}

fn commit(root: &Path, reference: &str) -> Result<String> {
    Ok(worktree::git(root, &["rev-parse", "--verify", &format!("{reference}^{{commit}}")])?.trim().into())
}

fn changed_files(root: &Path, base: &str, head: &str) -> Result<Vec<ChangedFile>> {
    let output = worktree::git(root, &["diff", "--no-ext-diff", "--no-textconv", "--find-renames", "--name-status", "-z", base, head, "--"])?;
    let mut fields = output.split_terminator('\0');
    let mut files = Vec::new();
    while let Some(status) = fields.next() {
        let path = fields.next().context("Missing path in Git diff.")?;
        let (previous_path, path) = if status.starts_with(['R', 'C']) {
            (Some(path.to_owned()), fields.next().context("Missing destination path in Git diff.")?)
        } else {
            (None, path)
        };
        files.push(ChangedFile { path: path.to_owned(), previous_path, status: status.to_owned() });
    }
    files.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(files)
}

pub fn view(root: &Path, role: Role, task: &str) -> Result<Review> {
    ensure!(role.implements_tasks(), "The task has no implementation branch.");
    let branch = worktree::branch_for(role, task)?;
    let head = commit(root, &format!("refs/heads/{branch}")).context("The task branch has not been created.")?;
    let recorded = commit(root, &base_ref(&branch)).ok();
    let recorded_base = recorded.is_some();
    let base = match recorded {
        Some(base) => base,
        None => worktree::git(root, &["merge-base", "HEAD", &head])?.trim().to_owned(),
    };
    let files = changed_files(root, &base, &head)?;
    Ok(Review { branch, base, head, recorded_base, files })
}

pub fn file_diff(root: &Path, role: Role, task: &str, head: &str, path: &str) -> Result<String> {
    let review = view(root, role, task)?;
    ensure!(review.head == head, "The branch changed. Refresh the review to load the current diff.");
    let file = review.files.iter().find(|file| file.path == path).context("This file is not in the task diff.")?;
    let mut args = vec!["--literal-pathspecs", "diff", "--no-ext-diff", "--no-textconv", "--no-color",
        "--no-relative", "--find-renames", &review.base, &review.head, "--", file.path.as_str()];
    if let Some(previous) = &file.previous_path {
        args.push(previous);
    }
    worktree::git(root, &args)
}

pub fn ready(root: &Path, checkout: &Path, role: Role, task: &str, governing_paths: impl Iterator<Item = impl AsRef<str>>) -> Result<()> {
    let review = view(root, role, task)?;
    ensure!(worktree::git(checkout, &["symbolic-ref", "--short", "HEAD"])?.trim() == review.branch,
        "The bot left its task branch. Return to it before requesting review.");
    ensure!(worktree::git(checkout, &["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"])?.is_empty(),
        "The task worktree has uncommitted changes. Commit them before requesting review.");
    ensure!(!review.files.is_empty(), "The task branch has no changes to review.");
    for path in governing_paths {
        let path = path.as_ref();
        if review.files.iter().any(|file| file.path == path || file.previous_path.as_deref() == Some(path)) {
            bail!("The task branch changes its governing document {path}. Request a SPEC or ADR revision before submitting the task.");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_to_the_recorded_base_and_keeps_renames_in_the_patch() {
        let root = std::env::temp_dir().join(format!("conclave-branch-review-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        worktree::git(&root, &["init"]).unwrap();
        std::fs::write(root.join(".gitignore"), ".conclave/\n").unwrap();
        std::fs::write(root.join("old.ts"), "export const old = 1;\n").unwrap();
        worktree::git(&root, &["add", "."]).unwrap();
        let commit_changes = |path: &Path| worktree::git(path, &[
            "-c", "user.name=Studio", "-c", "user.email=studio@example.invalid",
            "-c", "commit.gpgsign=false", "commit", "-m", "Snapshot",
        ]).unwrap();
        commit_changes(&root);
        let base = commit(&root, "HEAD").unwrap();
        let task = "SPEC-0001 · T2";
        let checkout = worktree::ensure(&root, Role::Backend, task).unwrap();
        let path = Path::new(&checkout.path);
        worktree::git(path, &["mv", "old.ts", "new.ts"]).unwrap();
        std::fs::write(path.join("second.ts"), "export const second = 2;\n").unwrap();
        worktree::git(path, &["add", "second.ts"]).unwrap();
        assert!(ready(&root, path, Role::Backend, task, std::iter::empty::<&str>()).is_err());
        commit_changes(path);
        // Advancing the PO branch does not change the task's comparison base.
        std::fs::write(root.join("po-only.ts"), "unchanged by the task\n").unwrap();
        worktree::git(&root, &["add", "po-only.ts"]).unwrap();
        commit_changes(&root);

        let review = view(&root, Role::Backend, task).unwrap();
        assert_eq!(review.base, base);
        assert!(review.recorded_base);
        assert_eq!(review.files.len(), 2);
        assert_eq!(review.files[0].previous_path.as_deref(), Some("old.ts"));
        assert!(file_diff(&root, Role::Backend, task, &review.head, "new.ts").unwrap().contains("rename to new.ts"));
        assert!(file_diff(&root, Role::Backend, task, &review.head, "po-only.ts").is_err());
        assert!(file_diff(&root, Role::Backend, task, &base, "new.ts").is_err());
        assert!(ready(&root, path, Role::Backend, task, ["old.ts"].into_iter()).is_err());
        ready(&root, path, Role::Backend, task, std::iter::empty::<&str>()).unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
}
