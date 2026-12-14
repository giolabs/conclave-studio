//! Assigning a task to a coding bot against a throwaway repo (BR-4, BR-5).

use conclave_studio::dispatch;
use conclave_studio::pipeline::log::HandoffLog;
use conclave_studio::pipeline::{Role, Stage};
use conclave_studio::worktree;
use std::path::{Path, PathBuf};
use std::process::Command;

const SPEC: &str = "---\nkind: spec\nid: SPEC-0003\nstatus: ready\nversion: 1.0.0\n---\n# SPEC-0003: Sessions\n\n## Tasks\n1. Session table → verify: `cargo test session`\n2. Token check middleware → verify: `cargo test auth`\n";

struct Repo(PathBuf);

impl Drop for Repo {
    fn drop(&mut self) {
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            panic!("cannot remove {}: {e}", self.0.display());
        }
    }
}

fn git(root: &Path, args: &[&str]) {
    let ok = Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args).current_dir(root).status().unwrap().success();
    assert!(ok, "git {args:?}");
}

fn repo(name: &str) -> Repo {
    let root = std::env::temp_dir().join(format!("conclave-studio-dispatch-{name}-{}", std::process::id()));
    std::fs::create_dir_all(root.join("docs/specs")).unwrap();
    std::fs::write(root.join("docs/specs/SPEC-0003-sessions.md"), SPEC).unwrap();
    git(&root, &["init", "-q"]);
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "Spec"]);
    Repo(root)
}

const TASK: &str = "SPEC-0003 · T2";

#[test]
fn assign_makes_the_worktree_and_logs_the_handoffs() {
    let r = repo("assign");
    let wt = dispatch::assign(&r.0, TASK, Role::Backend, 5).unwrap();
    assert_eq!(wt.branch, "bot/backend/SPEC-0003-t2");
    let log = HandoffLog::open(&r.0).unwrap().handoffs().unwrap();
    let route: Vec<(Role, Role, Stage)> = log.iter().map(|h| (h.from, h.to, h.stage)).collect();
    assert_eq!(route, [(Role::Po, Role::Backend, Stage::Tasks), (Role::Backend, Role::Backend, Stage::Code)]);
    assert_eq!(worktree::list(&r.0).unwrap(), vec![wt]);

    let to_qa = dispatch::finished(&r.0, TASK, 9).unwrap();
    assert_eq!((to_qa.from, to_qa.to, to_qa.stage), (Role::Backend, Role::Qa, Stage::Review));
}

#[test]
fn assign_refuses_bots_that_do_not_write_code_and_logs_nothing() {
    let r = repo("refuse");
    assert!(dispatch::assign(&r.0, TASK, Role::TechLead, 5).is_err());
    assert!(HandoffLog::open(&r.0).unwrap().handoffs().unwrap().is_empty());
}

#[test]
fn task_prompt_names_the_task_and_the_spec() {
    let r = repo("prompt");
    let p = dispatch::task_prompt(&r.0, TASK).unwrap();
    assert!(p.starts_with("Implement task 2 of SPEC-0003 (docs/specs/SPEC-0003-sessions.md): Token check middleware"), "{p}");
    assert!(dispatch::task_prompt(&r.0, "SPEC-0003 · T9").is_err());
}
