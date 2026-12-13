//! The upgrade contract (ADR-0004, R-0004-7): what every earlier release left on disk still
//! works in this build, so an update never breaks the bots' flow.
//!
//! `fixtures/upgrade/<tag>/` is a snapshot written by release `<tag>`: the app data folder
//! (`app-data/`) and a repository in the middle of the flow (`repo/`), with an idea, an ADR
//! waiting for the PO, an accepted ADR, a ready spec whose tasks are in code and review, the
//! team's definitions, and a bot turn cut off by the app closing. `expected/` holds what that
//! release read from it. Each snapshot is checked against this build:
//!
//! - the remembered projects survive and the onboarding does not come back;
//! - every card stays in the same column, with the same holder and the same grey zones;
//! - the bot definitions and team models read the same;
//! - the cut-off turn is still there, with the session `Continue` resumes.
//!
//! A release writes its own snapshot before it is tagged (the release workflow checks it):
//! `UPDATE_UPGRADE_FIXTURE=v0.1.5 cargo test -p conclave-studio --test upgrade`.
//! When a release changes on purpose how an earlier snapshot reads, it adds a data migration
//! (`src/upgrade.rs`) or says so in its release notes, and updates the older `expected/`
//! from the snapshot as it is: `UPDATE_UPGRADE_EXPECTED=v0.1.4 cargo test -p conclave-studio --test upgrade`.

use conclave_studio::board;
use conclave_studio::event::{BotEvent, Envelope};
use conclave_studio::models;
use conclave_studio::onboarding::{self, InitOptions};
use conclave_studio::pipeline::log::{HandoffLog, studio_dir};
use conclave_studio::pipeline::{Handoff, Role, Stage};
use conclave_studio::projects;
use conclave_studio::replay::{self, Replay};
use conclave_studio::runner;
use conclave_studio::team;
use conclave_studio::upgrade;
use serde_json::Value;
use std::path::{Path, PathBuf};

const IDEA: &str = "---\nkind: idea\nid: IDEA-0001\nstatus: ready\nversion: 1.0.0\n---\n# IDEA-0001: Guest checkout\n\n## Problem\nShoppers leave when they must sign up first.\n";
const ADR_OPEN: &str = "---\nkind: adr\nid: ADR-0001\nstatus: proposed\nversion: 0.1.0\ndate: 2026-12-01\ndeciders: [po]\napplies_to: [\"src/checkout/**\"]\nsupersedes: []\nspecs: []\n---\n# ADR-0001: Guest sessions live in a signed cookie\n\n## Context\n- Checkout needs a cart without an account.\n\n## Decision\nWe keep guest carts in a signed cookie.\n\n## Rules\n- R-0001-1 MUST sign the cookie.\n\n## Verify\n```bash\ntrue\n```\n\n## Alternatives\n- Do nothing: rejected.\n\n## Consequences\n- Bad: cookie size limit.\n\n## Out of scope\n- Accounts.\n\n## Open questions\n- [ ] 1. How long does a guest cart live? a) 7 days b) 30 days\n";
const ADR_DONE: &str = "---\nkind: adr\nid: ADR-0002\nstatus: accepted\nversion: 1.0.0\ndate: 2026-12-01\ndeciders: [po]\napplies_to: [\"src/**\"]\nsupersedes: []\nspecs: [SPEC-0001]\naccepted: 2026-12-02\n---\n# ADR-0002: Totals are computed on the server\n\n## Context\n- Prices change.\n\n## Decision\nThe server computes totals.\n\n## Rules\n- R-0002-1 MUST compute totals on the server.\n\n## Verify\n```bash\ntrue\n```\n\n## Alternatives\n- Do nothing: rejected.\n\n## Consequences\n- Bad: one more request.\n\n## Out of scope\n- Taxes.\n\n## Open questions\n- [x] 1. Round per line? a) yes (PO, 2026-12-02)\n";
const SPEC: &str = "---\nkind: spec\nid: SPEC-0001\nstatus: ready\nversion: 1.0.0\nadrs: [ADR-0002]\n---\n# SPEC-0001: Checkout totals\n\n## Tasks\n1. Totals endpoint → verify: `cargo test totals`\n2. Show totals in the cart → verify: `npm test cart`\n";

const TASK_1: &str = "SPEC-0001 · T1";
const TASK_2: &str = "SPEC-0001 · T2";
const SESSION: &str = "sess-backend-0001";

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn fixtures() -> PathBuf {
    crate_dir().join("fixtures/upgrade")
}

fn temp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("conclave-upgrade-contract-{name}-{}", std::process::id()));
    if dir.exists() {
        std::fs::remove_dir_all(&dir).unwrap();
    }
    dir
}

fn copy_tree(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let dest = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &dest);
        } else {
            std::fs::copy(entry.path(), dest).unwrap();
        }
    }
}

fn write(path: &Path, text: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn handoff(from: Role, to: Role, artifact: &str, stage: Stage, at_ms: u64) -> Handoff {
    Handoff { from, to, artifact: artifact.to_string(), stage, note: None, at_ms }
}

/// A repository in the middle of the flow, written with this build's own code.
fn make_repo(repo: &Path) {
    std::fs::create_dir_all(repo).unwrap();
    onboarding::init(repo, InitOptions::default()).unwrap();
    write(&repo.join("docs/ideas/IDEA-0001-guest-checkout.md"), IDEA);
    write(&repo.join("docs/adr/ADR-0001-guest-sessions.md"), ADR_OPEN);
    write(&repo.join("docs/adr/ADR-0002-server-totals.md"), ADR_DONE);
    write(&repo.join("docs/specs/SPEC-0001-checkout-totals.md"), SPEC);
    models::use_template(repo, models::Template::Economy).unwrap();
    let log = HandoffLog::open(repo).unwrap();
    for h in [
        handoff(Role::Po, Role::Backend, TASK_1, Stage::Tasks, 1_000),
        handoff(Role::Backend, Role::Backend, TASK_1, Stage::Code, 2_000),
        handoff(Role::Po, Role::Frontend, TASK_2, Stage::Tasks, 3_000),
        handoff(Role::Frontend, Role::Frontend, TASK_2, Stage::Code, 4_000),
        handoff(Role::Frontend, Role::Qa, TASK_2, Stage::Review, 5_000),
    ] {
        log.append(&h).unwrap();
    }
    let mut turns = Replay::default();
    for event in [
        BotEvent::SessionStarted { session_id: SESSION.to_string(), model: Some("sonnet".to_string()) },
        BotEvent::Text { text: "Adding the totals endpoint.".to_string() },
    ] {
        turns.record(&Envelope::new("backend", event));
    }
    turns.save(&replay::dir(&studio_dir(repo).unwrap()), "backend").unwrap();
}

/// What this build reads from a snapshot, as JSON.
fn read_back(repo: &Path) -> Value {
    let defs = team::load_all(repo).unwrap();
    let turns = Replay::load(&replay::dir(&studio_dir(repo).unwrap())).unwrap();
    serde_json::json!({
        "board": serde_json::to_value(board::snapshot(repo).unwrap()).unwrap(),
        "team": serde_json::to_value(defs).unwrap(),
        "models": serde_json::to_value(models::load(repo).unwrap()).unwrap(),
        "backend_session": turns.session("backend"),
    })
}

/// Write `fixtures/upgrade/<tag>/` from this build.
fn write_snapshot(tag: &str) {
    let out = fixtures().join(tag);
    if out.exists() {
        std::fs::remove_dir_all(&out).unwrap();
    }
    let repo = out.join("repo");
    make_repo(&repo);
    let app_data = out.join("app-data");
    std::fs::create_dir_all(&app_data).unwrap();
    projects::remember(&app_data, Path::new("/Users/po/shop")).unwrap();
    projects::remember(&app_data, Path::new("/Users/po/blog")).unwrap();
    onboarding::finish(&app_data, None, true).unwrap();
    // Read it back from a copy: in place, `fixtures/upgrade/.ignore` hides its documents.
    let work = temp(&format!("{tag}-write"));
    copy_tree(&repo, &work);
    let expected = serde_json::to_string_pretty(&read_back(&work)).unwrap() + "\n";
    std::fs::remove_dir_all(&work).unwrap();
    write(&out.join("expected/read-back.json"), &expected);
}

#[test]
fn every_earlier_release_still_works_after_the_update() {
    if let Some(tag) = std::env::var_os("UPDATE_UPGRADE_FIXTURE") {
        write_snapshot(&tag.to_string_lossy());
    }
    let mut tags: Vec<PathBuf> = std::fs::read_dir(fixtures()).unwrap().map(|e| e.unwrap().path()).filter(|p| p.is_dir()).collect();
    tags.sort();
    assert!(!tags.is_empty(), "no snapshots in {}", fixtures().display());
    for snapshot in tags {
        let tag = snapshot.file_name().unwrap().to_string_lossy().to_string();
        check_snapshot(&tag, &snapshot);
    }
}

fn check_snapshot(tag: &str, snapshot: &Path) {
    let work = temp(tag);
    copy_tree(snapshot, &work);
    if std::env::var_os("UPDATE_UPGRADE_EXPECTED").is_some_and(|t| t == tag) {
        let expected = serde_json::to_string_pretty(&read_back(&work.join("repo"))).unwrap() + "\n";
        write(&snapshot.join("expected/read-back.json"), &expected);
    }

    let app_data = work.join("app-data");
    let remembered = projects::paths(&app_data).unwrap();
    upgrade::prepare(&app_data, "this-build", 0).unwrap_or_else(|e| panic!("{tag}: the data folder does not migrate: {e:#}"));
    assert_eq!(projects::paths(&app_data).unwrap(), remembered, "{tag}: the remembered projects changed");
    assert!(onboarding::is_done(&app_data), "{tag}: the onboarding would show again");

    let repo = work.join("repo");
    let expected: Value = serde_json::from_str(&std::fs::read_to_string(snapshot.join("expected/read-back.json")).unwrap()).unwrap();
    let actual = read_back(&repo);
    for part in ["board", "team", "models", "backend_session"] {
        assert_eq!(actual[part], expected[part], "{tag}: {part} reads differently in this build. Add a data migration, or update fixtures/upgrade/{tag}/expected and say so in the release notes");
    }

    let turns = Replay::load(&replay::dir(&studio_dir(&repo).unwrap())).unwrap();
    let cut_off = turns.turn("backend").iter().any(|e| matches!(&e.event, BotEvent::TurnCompleted { ok: false, summary, .. } if summary == replay::INTERRUPTED));
    assert!(cut_off, "{tag}: the backend turn cut off by the update is not shown as interrupted");
    let def = team::load(&repo, Role::Backend).unwrap();
    let mut spec = runner::spec_for(&def, &repo, "continue", None);
    runner::resume(&mut spec, &turns.session("backend").unwrap()).unwrap_or_else(|e| panic!("{tag}: the backend bot cannot be continued: {e:#}"));
    std::fs::remove_dir_all(&work).unwrap();
}
