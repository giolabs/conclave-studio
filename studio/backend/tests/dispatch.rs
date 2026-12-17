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

fn repo(name: &str, committed: bool) -> Repo {
    let root = std::env::temp_dir().join(format!("conclave-studio-dispatch-{name}-{}", std::process::id()));
    std::fs::create_dir_all(root.join("docs/specs")).unwrap();
    std::fs::write(root.join("docs/specs/SPEC-0003-sessions.md"), SPEC).unwrap();
    git(&root, &["init", "-q"]);
    if committed {
        git(&root, &["add", "."]);
        git(&root, &["commit", "-q", "-m", "Spec"]);
    }
    Repo(root)
}

const TASK: &str = "SPEC-0003 · T2";

#[test]
fn confirm_preserves_the_assignment_until_the_po_starts() {
    let r = repo("assign", false);
    dispatch::confirm(&r.0, TASK, Role::Backend, 5).unwrap();
    dispatch::confirm(&r.0, TASK, Role::Backend, 5).unwrap();
    assert!(worktree::list(&r.0).unwrap().is_empty());
    assert_eq!(HandoffLog::open(&r.0).unwrap().handoffs().unwrap().len(), 1);
    assert_eq!(dispatch::ready_to_start(&r.0, TASK).unwrap_err().to_string(), "The repository needs its first Git commit.");
    git(&r.0, &["add", "."]);
    git(&r.0, &["commit", "-q", "-m", "Spec"]);
    let role = dispatch::ready_to_start(&r.0, TASK).unwrap();
    assert_eq!(role, Role::Backend);
    let wt = worktree::ensure(&r.0, role, TASK).unwrap();
    dispatch::started(&r.0, TASK, 7).unwrap();
    assert_eq!(wt.branch, "bot/backend/SPEC-0003-t2");
    let log = HandoffLog::open(&r.0).unwrap().handoffs().unwrap();
    let route: Vec<(Role, Role, Stage)> = log.iter().map(|h| (h.from, h.to, h.stage)).collect();
    assert_eq!(route, [(Role::Po, Role::Backend, Stage::Tasks), (Role::Backend, Role::Backend, Stage::Code)]);
    assert_eq!(worktree::list(&r.0).unwrap(), vec![wt]);

    assert!(dispatch::ready_to_start(&r.0, TASK).is_err());
    dispatch::interrupted(&r.0, TASK, 8).unwrap();
    assert_eq!(dispatch::ready_to_start(&r.0, TASK).unwrap(), Role::Backend);
    dispatch::started(&r.0, TASK, 9).unwrap();
    let to_qa = dispatch::finished(&r.0, TASK, 9).unwrap();
    assert_eq!((to_qa.from, to_qa.to, to_qa.stage), (Role::Backend, Role::Qa, Stage::Review));
}

#[test]
fn assign_refuses_bots_that_do_not_write_code_and_logs_nothing() {
    let r = repo("refuse", true);
    assert!(dispatch::confirm(&r.0, TASK, Role::TechLead, 5).is_err());
    assert!(HandoffLog::open(&r.0).unwrap().handoffs().unwrap().is_empty());
}

#[test]
fn task_prompt_names_the_task_and_the_spec() {
    let r = repo("prompt", true);
    let p = dispatch::task_prompt(&r.0, TASK).unwrap();
    assert!(p.starts_with("Implement task 2 of SPEC-0003 (docs/specs/SPEC-0003-sessions.md): Token check middleware"), "{p}");
    assert!(dispatch::task_prompt(&r.0, "SPEC-0003 · T9").is_err());
}

#[test]
fn pm_recommendation_does_not_confirm_or_move_a_task() {
    use conclave_studio::{actions::Routing, assignment, board};
    let r = repo("pm", true);
    let (review, prompt) = assignment::Review::prepare(&r.0, "SPEC-0003").unwrap();
    assert!(prompt.contains(TASK));
    review.save(&r.0, r#"[{"task":"SPEC-0003 · T2","role":"backend","reason":"The middleware runs on the server."}]"#).unwrap();
    let routing = Routing::load(&r.0, board::snapshot(&r.0).unwrap()).unwrap();
    let card = routing.cards.iter().find(|c| c.id == TASK).unwrap();
    assert_eq!(assignment::proposal(&r.0, &routing, card).unwrap().unwrap().role, Role::Backend);
    assert!(HandoffLog::open(&r.0).unwrap().handoffs().unwrap().is_empty());
    let mut changed = card.clone();
    changed.title = "Implement another feature".into();
    assert!(assignment::proposal(&r.0, &routing, &changed).unwrap().is_none());
}

#[test]
fn recommendations_accept_wrapped_json_and_markdown_tables() {
    use conclave_studio::{actions::Routing, assignment, board};
    let r = repo("structured-pm", true);
    let (review, _) = assignment::Review::prepare(&r.0, "SPEC-0003").unwrap();
    let routing = Routing::load(&r.0, board::snapshot(&r.0).unwrap()).unwrap();
    let card = routing.cards.iter().find(|c| c.id == TASK).unwrap();
    let table = "Recomendaciones del PM\n\n| Task | Bot | Motivo |\n|---|---|---|\n| T2 | backend | El middleware vive en el servidor. |";
    assert_eq!(review.save(&r.0, table).unwrap(), 1);
    assert_eq!(assignment::proposal(&r.0, &routing, card).unwrap().unwrap().role, Role::Backend);
    let structured = "Listo:\n```json\n{\"recommendations\":[{\"task\":\"SPEC-0003 · T2\",\"role\":\"backend\",\"reason\":\"Server middleware\"}]}\n```\nFin.";
    assert_eq!(review.save(&r.0, structured).unwrap(), 1);
    assert_eq!(assignment::proposal(&r.0, &routing, card).unwrap().unwrap().reason, "Server middleware");
}

#[test]
fn initial_commit_contains_only_selected_files_and_unblocks_the_assigned_task() {
    let r = repo("initial-commit", false);
    std::fs::write(r.0.join(".env"), "PRIVATE=fixture").unwrap();
    std::fs::write(r.0.join(".gitignore"), ".env\n").unwrap();
    std::fs::write(r.0.join("unselected.txt"), "User did not select this.").unwrap();
    git(&r.0, &["config", "user.name", "Studio test"]);
    git(&r.0, &["config", "user.email", "studio@example.invalid"]);
    dispatch::confirm(&r.0, TASK, Role::Backend, 5).unwrap();
    let files = worktree::initial_files(&r.0).unwrap();
    assert!(!files.iter().any(|file| file == ".env"));
    assert!(worktree::initial_commit(&r.0, &[".env".into()], "Invalid").is_err());
    let selected = vec!["docs/specs/SPEC-0003-sessions.md".into()];
    worktree::initial_commit(&r.0, &selected, "First project commit").unwrap();
    assert_eq!(dispatch::ready_to_start(&r.0, TASK).unwrap(), Role::Backend);
    let tree = Command::new("git").args(["ls-tree", "-r", "--name-only", "HEAD"]).current_dir(&r.0).output().unwrap();
    assert_eq!(String::from_utf8(tree.stdout).unwrap().trim(), selected[0]);
    assert!(worktree::initial_commit(&r.0, &selected, "Another commit").is_err());
}

#[test]
fn tech_lead_bootstrap_commits_the_spec_and_leaves_other_files_unstaged() {
    use conclave_studio::git_base::Preparation;
    let r = repo("automatic-base", false);
    std::fs::write(r.0.join(".env"), "private=fixture").unwrap();
    std::fs::write(r.0.join("draft.txt"), "Unrelated work").unwrap();
    git(&r.0, &["config", "user.name", "Studio test"]);
    git(&r.0, &["config", "user.email", "studio@example.invalid"]);
    dispatch::confirm(&r.0, TASK, Role::Backend, 5).unwrap();
    let (preparation, prompt) = Preparation::new(&r.0).unwrap();
    assert!(prompt.contains("docs/specs/SPEC-0003-sessions.md"));
    assert!(!prompt.contains(".env") && !prompt.contains("draft.txt"));
    assert!(!worktree::has_commit(&r.0).unwrap());
    preparation.commit(&r.0, r#"{"message":"Prepare session baseline"}"#).unwrap();
    assert_eq!(dispatch::ready_to_start(&r.0, TASK).unwrap(), Role::Backend);
    let tree = Command::new("git").args(["ls-tree", "-r", "--name-only", "HEAD"]).current_dir(&r.0).output().unwrap();
    assert_eq!(String::from_utf8(tree.stdout).unwrap().trim(), "docs/specs/SPEC-0003-sessions.md");
    assert!(worktree::list(&r.0).unwrap().is_empty());
}
