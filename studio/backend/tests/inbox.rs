//! Decision inbox and document detail against a throwaway repo.

use conclave_studio::document;
use conclave_studio::inbox::{self, accept, answer, request_changes};
use conclave_studio::pipeline::log::HandoffLog;
use conclave_studio::pipeline::{Handoff, Role, Stage};
use std::path::{Path, PathBuf};
use std::process::Command;

const ADR: &str = r#"---
kind: adr
id: ADR-0005
status: proposed
version: 0.3.0
applies_to: ["src/**"]
---
# ADR-0005: Auth with Clerk

## Context
- Fact with a source.
## Decision
Use Clerk.
## Rules
- R-0005-1 MUST verify webhook signatures.
## Verify
```bash
true
```
## Alternatives
- Auth0: rejected.
## Consequences
- Bad: vendor dependency.
## Out of scope
- SSO.
## Open questions
- [ ] Where does the user record of truth live?
  - a) Clerk, mirrored to Postgres by webhook ★
  - b) Postgres, Clerk only authenticates
"#;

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
    let root = std::env::temp_dir().join(format!("conclave-studio-inbox-{name}-{}", std::process::id()));
    std::fs::create_dir_all(root.join("docs/adr")).unwrap();
    std::fs::write(root.join("docs/adr/ADR-0005-auth.md"), ADR).unwrap();
    git(&root, &["init", "-q"]);
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "Propose ADR-0005"]);
    let to_po = Handoff { from: Role::TechLead, to: Role::Po, artifact: "ADR-0005".into(), stage: Stage::Adr, note: None, at_ms: 10 };
    HandoffLog::open(&root).unwrap().append(&to_po).unwrap();
    Repo(root)
}

fn status(root: &Path) -> String {
    let raw = std::fs::read_to_string(root.join("docs/adr/ADR-0005-auth.md")).unwrap();
    raw.lines().find_map(|l| l.strip_prefix("status: ")).unwrap().to_string()
}

#[test]
fn inbox_lists_cards_waiting_for_the_po_with_their_questions() {
    let r = repo("list");
    let items = inbox::inbox(&r.0).unwrap();
    assert_eq!(items.len(), 1);
    let item = &items[0];
    assert_eq!((item.card.id.as_str(), item.author, item.since_ms), ("ADR-0005", Role::TechLead, Some(10)));
    assert_eq!(item.questions[0].options.len(), 2);
    assert!(item.questions[0].options[0].recommended);
}

#[test]
fn inbox_answer_writes_the_choice_and_logs_the_note() {
    let r = repo("answer");
    let line = inbox::inbox(&r.0).unwrap()[0].questions[0].line;
    answer(&r.0, "ADR-0005", line, 'b', Some("Invites need our own logic"), 20).unwrap();
    let raw = std::fs::read_to_string(r.0.join("docs/adr/ADR-0005-auth.md")).unwrap();
    assert!(raw.contains("- [x] Where does the user record of truth live? → b) Postgres, Clerk only authenticates"));
    let decisions = HandoffLog::open(&r.0).unwrap().decisions().unwrap();
    assert_eq!(decisions[0].note.as_deref(), Some("Invites need our own logic"));
    assert!(answer(&r.0, "ADR-0005", line, 'a', None, 21).is_err(), "the question is closed now");
}

#[test]
fn inbox_accept_needs_no_grey_zones_and_hands_the_adr_to_the_tech_lead() {
    let r = repo("accept");
    let err = accept(&r.0, "ADR-0005", 30).unwrap_err().to_string();
    assert!(err.contains("grey zone"), "{err}");
    assert_eq!(status(&r.0), "proposed");
    let line = inbox::inbox(&r.0).unwrap()[0].questions[0].line;
    answer(&r.0, "ADR-0005", line, 'a', None, 31).unwrap();
    assert_eq!(accept(&r.0, "ADR-0005", 32).unwrap(), "accepted");
    assert_eq!(status(&r.0), "accepted");
    let last = HandoffLog::open(&r.0).unwrap().handoffs().unwrap().pop().unwrap();
    assert_eq!((last.from, last.to, last.stage), (Role::Po, Role::TechLead, Stage::Spec));
    assert!(inbox::inbox(&r.0).unwrap().is_empty());
    assert!(accept(&r.0, "ADR-0005", 33).is_err(), "already accepted");
}

#[test]
fn inbox_request_changes_sends_the_adr_back_with_the_note() {
    let r = repo("changes");
    assert!(request_changes(&r.0, "ADR-0005", "  ", 40).is_err());
    let h = request_changes(&r.0, "ADR-0005", "Compare Auth0 pricing", 41).unwrap();
    assert_eq!((h.to, h.note.as_deref()), (Role::TechLead, Some("Compare Auth0 pricing")));
    assert!(inbox::inbox(&r.0).unwrap().is_empty());
}

#[test]
fn inbox_requests_changes_on_unhanded_drafts_with_grey_zones() {
    let r = repo("unhanded");
    let log = HandoffLog::open(&r.0).unwrap();
    std::fs::remove_file(r.0.join(".conclave/studio/events.jsonl")).unwrap();
    let before = inbox::inbox(&r.0).unwrap();
    assert_eq!(before[0].card.holder, Role::TechLead);
    assert!(before[0].card.needs_you);
    let sent = request_changes(&r.0, "ADR-0005", "Explain the trade-off", 41).unwrap();
    assert_eq!((sent.from, sent.to, sent.stage), (Role::Po, Role::TechLead, Stage::Adr));
    assert_eq!(log.handoffs().unwrap(), [sent]);
    assert_eq!(status(&r.0), "proposed");
    assert!(inbox::inbox(&r.0).unwrap().is_empty());
    assert!(request_changes(&r.0, "ADR-0005", "Do not duplicate my request", 42).is_err());
}

#[test]
fn document_view_has_steps_versions_and_a_diff() {
    let r = repo("doc");
    let v = document::view(&r.0, "adr-0005").unwrap();
    assert_eq!((v.title.as_str(), v.status.as_str(), v.version.as_deref()), ("Auth with Clerk", "proposed", Some("0.3.0")));
    assert_eq!(v.steps, ["proposed", "accepted", "superseded", "rejected"]);
    assert!(v.body.starts_with("# ADR-0005"));
    assert_eq!((v.grey_zones, v.verify.as_slice()), (1, ["true".to_string()].as_slice()));
    assert_eq!(v.versions.len(), 1);
    assert_eq!(v.versions[0].subject, "Propose ADR-0005");
    let line = v.questions[0].line;
    answer(&r.0, "ADR-0005", line, 'a', None, 50).unwrap();
    let d = document::diff(&r.0, &v.path, &v.versions[0].commit).unwrap();
    assert!(d.contains("+- [x] Where does the user record of truth live?"), "{d}");
    assert!(document::diff(&r.0, &v.path, "HEAD; rm -rf /").is_err());
}

#[test]
fn scrum_plugin_documents_open_read_only() {
    let r = repo("scrum");
    let dir = r.0.join("conclave/product/adr");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("ADR-001-stack.md"), "---\nid: \"ADR-001\"\ntitle: \"Stack\"\nstatus: proposed\n---\n# ADR-001: Stack\n\n- [ ] Open question?\n").unwrap();
    let v = document::view(&r.0, "ADR-001").unwrap();
    assert_eq!((v.kind, v.owner.as_deref(), v.status.as_str(), v.title.as_str()), (None, Some("scrum"), "proposed", "Stack"));
    assert_eq!(v.steps, ["proposed", "accepted"]);
    assert!(v.questions.is_empty() && v.errors.is_empty() && v.impact.is_empty());
    std::fs::write(r.0.join("notes.md"), "---\nid: NOTE-1\n---\n# Note\n").unwrap();
    let note = document::view(&r.0, "NOTE-1").unwrap();
    assert_eq!((note.kind, note.owner.as_deref(), note.steps.len()), (None, Some("other"), 0));
}

#[test]
fn an_archived_adr_with_the_same_id_does_not_hide_the_conclave_one() {
    let r = repo("archive");
    std::fs::create_dir_all(r.0.join("_archive/adr")).unwrap();
    std::fs::write(r.0.join("_archive/adr/0001-old.md"), "---\nid: ADR-0005\nstatus: accepted\n---\n# ADR-0005: Old\n").unwrap();
    let v = document::view(&r.0, "ADR-0005").unwrap();
    assert_eq!((v.kind, v.path.as_str()), (Some(conclave::doc::Kind::Adr), "docs/adr/ADR-0005-auth.md"));
}

#[test]
fn a_repo_without_commits_shows_no_versions() {
    let root = std::env::temp_dir().join(format!("conclave-studio-inbox-nocommit-{}", std::process::id()));
    std::fs::create_dir_all(root.join("docs/adr")).unwrap();
    let r = Repo(root);
    std::fs::write(r.0.join("docs/adr/ADR-0005-auth.md"), ADR).unwrap();
    git(&r.0, &["init", "-q"]);
    let v = document::view(&r.0, "ADR-0005").unwrap();
    assert!(v.versions.is_empty());
}

#[test]
fn converting_writes_on_its_own_branch_and_the_board_shows_each_document_once() {
    let root = std::env::temp_dir().join(format!("conclave-studio-inbox-import-{}", std::process::id()));
    let r = Repo(root);
    let adr = r.0.join("conclave/product/adr");
    std::fs::create_dir_all(&adr).unwrap();
    std::fs::write(adr.join("ADR-001-stack.md"), "---\nid: \"ADR-001\"\ntitle: \"Stack\"\nstatus: proposed\n---\n# ADR-001: Stack\n\n## Decision\n\nRust.\n").unwrap();
    conclave::config::Config::defaults("none", vec![]).save(&r.0).unwrap();
    git(&r.0, &["init", "-q"]);
    let mut branch = None;
    conclave_studio::convert::run(&r.0, &mut |p| {
        if let conclave_studio::convert::Progress::Branch { name } = p {
            branch = name;
        }
    })
    .unwrap();
    assert_eq!(branch.as_deref(), Some("conclave-import-scrum"));
    let head = Command::new("git").args(["symbolic-ref", "--short", "HEAD"]).current_dir(&r.0).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&head.stdout).trim(), "conclave-import-scrum");
    let board = conclave_studio::board::snapshot(&r.0).unwrap();
    assert_eq!(board.cards.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["ADR-0001"]);
}

#[test]
fn a_converted_document_with_grey_zones_waits_in_the_inbox_without_a_handoff() {
    let root = std::env::temp_dir().join(format!("conclave-studio-inbox-converted-{}", std::process::id()));
    std::fs::create_dir_all(root.join("docs/adr")).unwrap();
    let r = Repo(root);
    let adr = ADR
        .replace("status: proposed\n", "status: proposed\nimported_from: conclave/product/adr/ADR-005-auth.md\n")
        .replace("applies_to: [\"src/**\"]", "applies_to: []")
        .replace("- Auth0: rejected.", "- [?] Options considered.")
        .replace("  - a) Clerk, mirrored to Postgres by webhook ★\n  - b) Postgres, Clerk only authenticates\n", "");
    std::fs::write(r.0.join("docs/adr/ADR-0005-auth.md"), adr).unwrap();
    let items = inbox::inbox(&r.0).unwrap();
    let item = items.iter().find(|i| i.card.id == "ADR-0005").expect("the ADR waits in the inbox");
    assert_eq!(item.questions.len(), 1);
    assert!(item.questions[0].options.is_empty());
    assert_eq!(item.unresolved.len(), 2, "{:?}", item.unresolved);
    let assumption = item.unresolved.iter().find(|u| u.field.is_none()).unwrap();
    assert_eq!(assumption.text, "Options considered.");
    inbox::resolve(&r.0, "ADR-0005", assumption.line, None, "Auth0: no free organizations tier.", 4).unwrap();
    inbox::resolve(&r.0, "ADR-0005", 0, Some("applies_to"), "apps/api/**, packages/auth/**", 4).unwrap();
    assert!(inbox::inbox(&r.0).unwrap()[0].unresolved.is_empty());
    inbox::answer_in_words(&r.0, "ADR-0005", item.questions[0].line, "Clerk, mirrored to Postgres", 5).unwrap();
    let after = inbox::inbox(&r.0).unwrap();
    assert_eq!((after[0].questions.len(), after[0].card.grey_zones), (0, 0), "a converted document waits until it is accepted");
    let text = std::fs::read_to_string(r.0.join("docs/adr/ADR-0005-auth.md")).unwrap();
    assert!(text.contains("- [x] Where does the user record of truth live? → Clerk, mirrored to Postgres"));
    assert!(text.contains("- Auth0: no free organizations tier.") && text.contains(r#"applies_to: ["apps/api/**","packages/auth/**"]"#), "{text}");
}

#[test]
fn a_fill_run_keeps_the_draft_visible_and_records_the_actual_markdown_changes() {
    use conclave_studio::grey_review::{Outcome, ReviewRun};

    let r = repo("grey-review");
    std::fs::remove_file(r.0.join(".conclave/studio/events.jsonl")).unwrap();
    let path = r.0.join("docs/adr/ADR-0005-auth.md");
    let draft = format!("{}## Open questions\n", ADR.split("## Open questions").next().unwrap())
        .replace("- Fact with a source.", "- [?] Cite a source.");
    std::fs::write(&path, &draft).unwrap();
    let first = inbox::inbox(&r.0).unwrap().pop().unwrap();
    assert_eq!(first.unresolved[0].section.as_deref(), Some("Context"));
    assert_eq!(first.card.holder, Role::TechLead);
    let run = ReviewRun::prepare(&r.0, "ADR-0005", 20).unwrap();
    run.start(&r.0).unwrap();
    std::fs::write(&path, draft.replace("[?] Cite a source.", "Document the provider contract.")).unwrap();
    let active = inbox::inbox(&r.0).unwrap().pop().unwrap();
    assert!(active.unresolved.is_empty());
    assert_eq!(active.review.unwrap().outcome, Outcome::Running);
    run.finish(&r.0, None, 30).unwrap();

    let updated = inbox::inbox(&r.0).unwrap().pop().unwrap();
    assert_eq!(updated.card.holder, Role::Po);
    assert_eq!(updated.card.status.as_deref(), Some("proposed"));
    let result = updated.review.unwrap();
    assert_eq!(result.outcome, Outcome::Complete);
    assert!(result.patch.contains("-- [?] Cite a source."));
    assert!(result.patch.contains("+- Document the provider contract."));
    assert_eq!(accept(&r.0, "ADR-0005", 31).unwrap(), "accepted");
    assert!(inbox::inbox(&r.0).unwrap().is_empty());
}
