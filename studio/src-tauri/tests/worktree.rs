//! Worktree manager against a throwaway repo (R-0003-7).

use conclave_studio::pipeline::Role;
use conclave_studio::worktree::{self, branch_for};
use std::path::{Path, PathBuf};
use std::process::Command;

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            panic!("cannot remove {}: {e}", self.0.display());
        }
    }
}

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args).current_dir(root).output().unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

fn repo(name: &str) -> Repo {
    let root = std::env::temp_dir().join(format!("conclave-studio-worktree-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("README.md"), "# demo\n").unwrap();
    git(&root, &["init", "-q"]);
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "init"]);
    Repo(root)
}

const TASK: &str = "SPEC-0003 · T2";

#[test]
fn worktree_branch_names_follow_the_spec() {
    assert_eq!(branch_for(Role::Backend, TASK).unwrap(), "bot/backend/SPEC-0003-t2");
    assert_eq!(branch_for(Role::Backend, "FS-005").unwrap(), "bot/backend/FS-005", "the repo's own task ids work too");
    assert!(branch_for(Role::Backend, "../x").is_err());
    assert!(branch_for(Role::Backend, "--force").is_err());
    assert!(branch_for(Role::Backend, "a b").is_err());
    assert!(branch_for(Role::Backend, "../x · T1").is_err());
}

#[test]
fn worktree_is_created_once_per_task_outside_the_po_tree() {
    let r = repo("create");
    let w = worktree::ensure(&r.0, Role::Backend, TASK).unwrap();
    assert_eq!(w.branch, "bot/backend/SPEC-0003-t2");
    assert!(Path::new(&w.path).join("README.md").exists());
    assert_eq!(git(Path::new(&w.path), &["branch", "--show-current"]).trim(), w.branch);
    // The PO's tree stays on its branch and clean.
    assert_ne!(git(&r.0, &["branch", "--show-current"]).trim(), w.branch);
    assert_eq!(git(&r.0, &["status", "--porcelain"]), "");
    assert_eq!(worktree::ensure(&r.0, Role::Backend, TASK).unwrap(), w);
    assert_eq!(worktree::list(&r.0).unwrap(), vec![w]);
}

#[test]
fn worktree_only_for_bots_that_write_code() {
    let r = repo("roles");
    assert!(worktree::ensure(&r.0, Role::TechLead, TASK).is_err());
}

#[test]
fn worktree_remove_keeps_the_branch_and_reuses_it() {
    let r = repo("remove");
    let w = worktree::ensure(&r.0, Role::Frontend, TASK).unwrap();
    std::fs::write(Path::new(&w.path).join("ui.txt"), "x").unwrap();
    assert!(worktree::remove(&r.0, Role::Frontend, TASK).is_err(), "dirty worktree must stay");
    git(Path::new(&w.path), &["add", "."]);
    git(Path::new(&w.path), &["commit", "-q", "-m", "ui"]);
    worktree::remove(&r.0, Role::Frontend, TASK).unwrap();
    assert!(worktree::list(&r.0).unwrap().is_empty());
    assert!(git(&r.0, &["branch", "--list", &w.branch]).contains(&w.branch));
    let again = worktree::ensure(&r.0, Role::Frontend, TASK).unwrap();
    assert!(Path::new(&again.path).join("ui.txt").exists());
}

#[test]
fn worktree_list_drops_entries_git_forgot() {
    let r = repo("forgot");
    let w = worktree::ensure(&r.0, Role::Designer, TASK).unwrap();
    git(&r.0, &["worktree", "remove", "--force", &w.path]);
    assert!(worktree::list(&r.0).unwrap().is_empty());
}
