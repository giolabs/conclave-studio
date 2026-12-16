//! Permission bridge for Claude Code runs (R-0003-8): the MCP side, the socket and the run.

use conclave_studio::bridge::{self, NEXT_TOOL, PROMPT_TOOL};
use conclave_studio::route::ActionKind;
use conclave_studio::event::{Action, BotEvent, Envelope};
use conclave_studio::pipeline::Role;
use conclave_studio::runner;
use conclave_studio::team::default_def;
use serde_json::{Value, json};
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::mpsc::channel;
use std::time::Duration;

fn socket(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("cs-{name}-{}.sock", std::process::id()))
}

fn mcp(socket: &std::path::Path, messages: &[Value]) -> Vec<Value> {
    let input: String = messages.iter().map(|m| format!("{m}\n")).collect();
    let mut out = Vec::new();
    bridge::serve(socket, Cursor::new(input), &mut out).unwrap();
    String::from_utf8(out).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
}

fn call(tool: &str, input: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "approve", "arguments": {"tool_name": tool, "input": input, "tool_use_id": "toolu_1"}}})
}

fn verdict(response: &Value) -> Value {
    serde_json::from_str(response["result"]["content"][0]["text"].as_str().unwrap()).unwrap()
}

#[test]
fn bridge_speaks_mcp_with_one_tool() {
    let out = mcp(&socket("mcp"), &[
        json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "claude-code", "version": "2"}}}),
        json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
        json!({"jsonrpc": "2.0", "id": 3, "method": "resources/list"}),
    ]);
    assert_eq!(out.len(), 3, "notifications get no answer");
    assert_eq!(out[0]["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(out[1]["result"]["tools"][0]["name"], "approve");
    assert_eq!(PROMPT_TOOL, "mcp__conclave__approve");
    assert_eq!(out[2]["error"]["code"], -32601);
}

#[test]
fn bridge_denies_when_studio_is_not_listening() {
    let out = mcp(&socket("gone"), &[call("Bash", json!({"command": "ls"}))]);
    let v = verdict(&out[0]);
    assert_eq!(v["behavior"], "deny");
    assert!(v["message"].as_str().unwrap().contains("not reachable"));
}

#[test]
fn bridge_returns_the_po_answer_from_the_socket() {
    let path = socket("answer");
    let _listener = bridge::listen(&path, |asked| {
        let verdict = match asked.tool.as_str() {
            "Edit" => bridge::Verdict::Allow,
            "AskUserQuestion" => bridge::Verdict::Answer(json!({"Which store?": "Postgres"}).as_object().unwrap().clone()),
            _ => bridge::Verdict::Deny,
        };
        asked.reply.send(verdict).unwrap();
    })
    .unwrap();
    let input = json!({"file_path": "src/auth.rs", "old_string": "a", "new_string": "b"});
    let allowed = verdict(&mcp(&path, &[call("Edit", input.clone())])[0]);
    assert_eq!(allowed, json!({"behavior": "allow", "updatedInput": input}));
    let denied = verdict(&mcp(&path, &[call("Bash", json!({"command": "rm -rf target"}))])[0]);
    assert_eq!(denied["behavior"], "deny");
    let questions = json!({"questions": [{"question": "Which store?", "header": "Store", "options": [{"label": "Postgres", "description": ""}, {"label": "SQLite", "description": ""}], "multiSelect": false}]});
    let answered = verdict(&mcp(&path, &[call("AskUserQuestion", questions.clone())])[0]);
    assert_eq!(answered["behavior"], "allow");
    assert_eq!(answered["updatedInput"]["questions"], questions["questions"]);
    assert_eq!(answered["updatedInput"]["answers"], json!({"Which store?": "Postgres"}));
}

#[test]
fn bridge_claude_args_load_the_server_and_name_the_tool() {
    let args = bridge::claude_args(std::path::Path::new("/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio"), std::path::Path::new("/r/.conclave/studio/bridge-backend.sock"));
    let config: Value = serde_json::from_str(&args[1]).unwrap();
    assert_eq!(config["mcpServers"]["conclave"]["args"], json!(["permission-bridge", "/r/.conclave/studio/bridge-backend.sock"]));
    assert_eq!(args[2..], ["--permission-prompt-tool", PROMPT_TOOL, "--allowedTools", NEXT_TOOL]);
}

fn next_call(steps: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": {"name": "next", "arguments": {"steps": steps}}})
}

#[test]
fn bridge_keeps_the_next_steps_a_bot_proposes() {
    let path = socket("next");
    let out = mcp(&path, &[
        json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
        next_call(json!([{"action": "write_spec", "artifact": "ADR-0007", "why": "It was accepted"}, {"action": "implement", "artifact": "FS-005", "area": "API"}])),
    ]);
    assert_eq!(out[0]["result"]["tools"][1]["name"], "next");
    assert_eq!(out[1]["result"]["isError"], Value::Null);
    let actions = bridge::take_next(&path).unwrap();
    assert_eq!(actions.iter().map(|a| (a.kind, a.artifact.as_deref())).collect::<Vec<_>>(), [(ActionKind::WriteSpec, Some("ADR-0007")), (ActionKind::Implement, Some("FS-005"))]);
    assert_eq!(actions[1].area.as_deref(), Some("api"));
    assert!(bridge::take_next(&path).unwrap().is_empty(), "taken once");
}

#[test]
fn bridge_refuses_next_steps_outside_the_catalog() {
    let path = socket("next-bad");
    let out = mcp(&path, &[next_call(json!([{"action": "deploy"}])), next_call(json!([{"action": "review"}, {"action": "review"}, {"action": "review"}, {"action": "review"}]))]);
    assert_eq!(out[0]["result"]["isError"], true);
    assert!(out[0]["result"]["content"][0]["text"].as_str().unwrap().contains("not an action kind"));
    assert!(out[1]["result"]["content"][0]["text"].as_str().unwrap().contains("at most 3"));
    assert!(bridge::take_next(&path).unwrap().is_empty());
}

/// A Claude run with the bridge: the request reaches the PO as an approval, and the answer
/// goes back to Claude Code.
#[test]
fn bridge_routes_a_claude_permission_prompt_to_the_po() {
    let path = socket("run");
    let def = default_def(Role::Backend);
    let target = runner::BridgeTarget { exe: std::path::Path::new("conclave-studio"), socket: path.clone() };
    let mut spec = runner::spec_for(&def, &std::env::temp_dir(), "Implement SPEC-0003 · T2", Some(target));
    assert!(spec.args.iter().any(|a| a == "--permission-prompt-tool"));
    spec.program = PathBuf::from("sh");
    spec.args = vec!["-c".into(), "cat > /dev/null; exec sleep 5".into()];
    let (tx, rx) = channel::<Envelope>();
    let run = runner::start(spec, move |e| tx.send(e).expect("test receiver alive"));
    std::thread::sleep(Duration::from_millis(200));

    let ask = std::thread::spawn({
        let path = path.clone();
        move || mcp(&path, &[call("Bash", json!({"command": "cargo test auth"}))])
    });
    let env = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    let BotEvent::ApprovalRequested { request_id, action, .. } = env.event else { panic!("expected an approval, got {:?}", env.event) };
    assert_eq!(action, Action::Command { command: "cargo test auth".into() });
    run.approve(&request_id, true).unwrap();
    assert_eq!(verdict(&ask.join().unwrap()[0])["behavior"], "allow");
    let resolved = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(resolved.event, BotEvent::RequestResolved { request_id: request_id.clone() });
    assert!(run.approve(&request_id, true).unwrap_err().to_string().contains("no longer waiting"));

    let accept = std::thread::spawn({
        let path = path.clone();
        move || mcp(&path, &[call("Bash", json!({"command": "conclave accept ADR-0005"}))])
    });
    assert_eq!(verdict(&accept.join().unwrap()[0])["behavior"], "deny");
    let env = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(matches!(env.event, BotEvent::PermissionDenied { ref tool, .. } if tool == "conclave accept"));

    run.stop().unwrap();
    run.join();
    assert!(!path.exists(), "the socket goes away with the run");
}
