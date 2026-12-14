//! Golden replay of recorded runtime output for the webview tests (SPEC-0004 task 9).
//!
//! The adapters turn the fixtures into `BotEvent` envelopes; the webview's animation tests
//! replay the same envelopes from `studio/frontend/src/test/replay.json`. Regenerate the file with
//! `UPDATE_REPLAY=1 cargo test -p conclave-studio replay`.

use std::path::{Path, PathBuf};

use conclave_studio::claude_adapter;
use conclave_studio::codex_adapter::CodexAdapter;
use conclave_studio::event::Envelope;

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn lines(path: &Path) -> Vec<String> {
    let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("read {}: {e}", path.display()));
    text.lines().filter(|l| !l.trim().is_empty()).map(str::to_string).collect()
}

fn replay() -> Vec<Envelope> {
    let fixtures = crate_dir().join("fixtures");
    let mut out: Vec<Envelope> = lines(&fixtures.join("claude/edit-file.jsonl"))
        .iter()
        .flat_map(|l| claude_adapter::map_line(l))
        .map(|e| Envelope::new("tech_lead", e))
        .collect();
    let mut codex = CodexAdapter::new();
    for l in lines(&fixtures.join("codex/edit-and-test.jsonl")) {
        out.extend(codex.map_line(&l).into_iter().map(|e| Envelope::new("backend", e)));
    }
    out
}

#[test]
fn replay_matches_the_webview_fixture() {
    let golden = crate_dir().join("../frontend/src/test/replay.json");
    let actual = serde_json::to_string_pretty(&replay()).expect("serialize replay") + "\n";
    if std::env::var_os("UPDATE_REPLAY").is_some() {
        std::fs::write(&golden, &actual).expect("write replay.json");
    }
    let expected = std::fs::read_to_string(&golden).expect("read replay.json; run with UPDATE_REPLAY=1");
    assert_eq!(expected, actual, "replay.json is stale: run UPDATE_REPLAY=1 cargo test -p conclave-studio replay");
}
