//! Bot runs against fake runtimes that replay the recorded fixtures (SPEC-0004 task 10).

use conclave_studio::event::{BotEvent, Envelope};
use conclave_studio::pipeline::Role;
use conclave_studio::runner::{self, RunSpec};
use conclave_studio::team::{Runtime, default_def};
use std::path::PathBuf;
use std::sync::mpsc::channel;
use std::time::Duration;

fn fixture(name: &str) -> String {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures").join(name).display().to_string()
}

/// A runtime that prints `fixture` and copies what Studio writes to `stdin_copy`.
fn fake(runtime: Runtime, script: String) -> RunSpec {
    let mut def = default_def(Role::Backend);
    def.runtime = runtime;
    let mut spec = runner::spec_for(&def, &std::env::temp_dir(), "Implement SPEC-0003 · T2", None);
    spec.program = PathBuf::from("sh");
    spec.args = vec!["-c".into(), script];
    spec
}

fn collect(spec: RunSpec) -> Vec<BotEvent> {
    let (tx, rx) = channel::<Envelope>();
    let run = runner::start(spec, move |e| tx.send(e).expect("test receiver alive"));
    run.join();
    rx.iter().map(|e| {
        assert_eq!(e.bot, "backend");
        e.event
    }).collect()
}

fn completed(events: &[BotEvent]) -> Vec<(bool, String)> {
    events.iter().filter_map(|e| match e {
        BotEvent::TurnCompleted { ok, summary, .. } => Some((*ok, summary.clone())),
        _ => None,
    }).collect()
}

#[test]
fn runner_claude_run_maps_the_stream_and_completes_once() {
    let events = collect(fake(Runtime::Claude, format!("cat > /dev/null; cat '{}'", fixture("claude/edit-file.jsonl"))));
    assert!(matches!(events[0], BotEvent::SessionStarted { .. }));
    let done = completed(&events);
    assert_eq!(done.len(), 1);
    assert!(done[0].0);
}

#[test]
fn runner_codex_handshake_starts_the_thread_and_the_turn() {
    let copy = std::env::temp_dir().join(format!("runner-codex-stdin-{}", std::process::id()));
    let script = format!("cat '{}'; cat > '{}'", fixture("codex/edit-and-test.jsonl"), copy.display());
    let events = collect(fake(Runtime::Codex, script));
    let sent = std::fs::read_to_string(&copy).unwrap();
    std::fs::remove_file(&copy).unwrap();
    let methods: Vec<String> = sent.lines().map(|l| serde_json::from_str::<serde_json::Value>(l).unwrap()["method"].as_str().unwrap_or("").to_string()).collect();
    assert_eq!(methods, ["initialize", "initialized", "thread/start", "turn/start"]);
    assert!(sent.contains("\"developerInstructions\":\"# Backend"));
    assert!(sent.contains("Implement SPEC-0003 · T2"));
    assert!(events.iter().any(|e| matches!(e, BotEvent::ApprovalRequested { .. })));
    assert_eq!(completed(&events).len(), 1);
}

#[test]
fn runner_declines_conclave_accept_without_asking_the_po() {
    let copy = std::env::temp_dir().join(format!("runner-accept-stdin-{}", std::process::id()));
    let script = format!("cat '{}'; cat > '{}'", fixture("codex/accept-declined.jsonl"), copy.display());
    let events = collect(fake(Runtime::Codex, script));
    let sent = std::fs::read_to_string(&copy).unwrap();
    std::fs::remove_file(&copy).unwrap();
    assert!(sent.contains(r#""id":"req-7","result":{"decision":"decline"}"#), "{sent}");
    assert!(events.iter().any(|e| matches!(e, BotEvent::PermissionDenied { tool, .. } if tool == "conclave accept")));
    assert!(!events.iter().any(|e| matches!(e, BotEvent::ApprovalRequested { .. })));
}

#[test]
fn runner_missing_cli_blocks_the_bot() {
    let mut spec = fake(Runtime::Claude, String::new());
    spec.program = PathBuf::from("conclave-test-no-such-cli");
    assert_eq!(completed(&collect(spec)), [(false, "conclave-test-no-such-cli CLI not found".to_string())]);
}

#[test]
fn runner_early_exit_reports_status_and_stderr() {
    let done = completed(&collect(fake(Runtime::Claude, "cat > /dev/null; echo 'not logged in' >&2; exit 3".into())));
    assert_eq!(done.len(), 1);
    assert!(!done[0].0);
    assert!(done[0].1.contains("exited") && done[0].1.contains("not logged in"), "{}", done[0].1);
}

#[test]
fn runner_stop_ends_the_run_as_failed() {
    let (tx, rx) = channel::<Envelope>();
    let run = runner::start(fake(Runtime::Codex, "sleep 30".into()), move |e| tx.send(e).expect("test receiver alive"));
    std::thread::sleep(Duration::from_millis(100));
    run.stop().unwrap();
    run.join();
    let events: Vec<BotEvent> = rx.iter().map(|e| e.event).collect();
    assert_eq!(completed(&events), [(false, "stopped by the PO".to_string())]);
}

/// The fake prints a line every 50 ms; paused, it prints nothing.
#[test]
fn runner_pause_suspends_the_processes_and_resume_continues() {
    let (tx, rx) = channel::<Envelope>();
    let script = "i=0; while [ $i -lt 400 ]; do echo \"{\\\"type\\\":\\\"tick\\\"}\"; i=$((i+1)); sleep 0.05; done";
    let run = runner::start(fake(Runtime::Claude, script.into()), move |e| tx.send(e).expect("test receiver alive"));
    rx.recv_timeout(Duration::from_secs(5)).expect("the fake is printing");

    run.pause().unwrap();
    let until_paused: Vec<BotEvent> = rx.iter().map(|e| e.event).take_while(|e| *e != BotEvent::Paused).collect();
    assert!(until_paused.iter().all(|e| matches!(e, BotEvent::Warning { .. })));
    // A line already in the pipe may still arrive; after that, silence.
    std::thread::sleep(Duration::from_millis(200));
    while rx.try_recv().is_ok() {}
    assert!(rx.recv_timeout(Duration::from_millis(400)).is_err(), "a paused run must not print");

    run.resume().unwrap();
    assert_eq!(rx.recv_timeout(Duration::from_secs(5)).unwrap().event, BotEvent::Resumed);
    rx.recv_timeout(Duration::from_secs(5)).expect("the fake prints again");

    run.pause().unwrap();
    run.stop().unwrap();
    run.join();
    let rest: Vec<BotEvent> = rx.iter().map(|e| e.event).collect();
    assert_eq!(completed(&rest), [(false, "stopped by the PO".to_string())]);
}
