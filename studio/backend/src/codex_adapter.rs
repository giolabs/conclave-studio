//! Codex runtime: `codex app-server` over stdio (R-0003-3), mapped into `BotEvent`s.
//!
//! The server speaks JSON-RPC without the `jsonrpc` field, one message per line: notifications
//! (`method` + `params`), requests that need an answer (`id` + `method`, the approvals) and
//! responses to our own requests (`id` + `result` or `error`). Names are pinned in
//! [`crate::codex_protocol`].

use crate::codex_protocol::{SERVER_NOTIFICATIONS, SERVER_REQUESTS};
use crate::event::{Action, BotEvent, LimitStatus};
use serde_json::{Value, json};
use std::collections::HashMap;

/// Arguments after `codex`. Only stdio: no WebSocket or socket listener (R-0003-3).
pub const ARGS: &[&str] = &["app-server"];

/// Lines kept from the end of a command's output.
const OUTPUT_TAIL_LINES: usize = 10;

/// The first request on a new connection.
pub fn initialize(id: u64, version: &str) -> String {
    json!({"id": id, "method": "initialize", "params": {"clientInfo": {"name": "conclave-studio", "title": "Conclave Studio", "version": version}}}).to_string()
}

/// Sent once the `initialize` response arrives.
pub fn initialize_discovery(id: u64, version: &str) -> String {
    let mut message: Value = serde_json::from_str(&initialize(id, version)).expect("valid initialize message");
    message["params"]["capabilities"] = json!({"experimentalApi": true});
    message.to_string()
}

pub fn discovery_question_tool() -> Value {
    json!({
        "type": "function",
        "name": "AskUserQuestion",
        "description": "Ask the Product Owner questions or request a document review in Conclave Studio. Wait for its answers.",
        "inputSchema": {
            "type": "object", "required": ["questions"], "additionalProperties": false,
            "properties": {"questions": {
                "type": "array", "minItems": 1, "maxItems": 3,
                "items": {"type": "object", "required": ["question", "header", "options", "multiSelect"], "additionalProperties": false,
                    "properties": {
                        "question": {"type": "string"}, "header": {"type": "string"}, "multiSelect": {"type": "boolean"},
                        "options": {"type": "array", "minItems": 2, "maxItems": 4, "items": {
                            "type": "object", "required": ["label", "description"], "additionalProperties": false,
                            "properties": {"label": {"type": "string"}, "description": {"type": "string"}}
                        }}
                    }
                }
            }}
        }
    })
}

pub fn question_response(id: &Value, success: bool, output: String) -> String {
    json!({"id": id, "result": {"success": success, "contentItems": [{"type": "inputText", "text": output}]}}).to_string()
}

pub fn initialized() -> String {
    json!({"method": "initialized"}).to_string()
}

/// Start a thread whose commands run in `cwd` (the bot's worktree, R-0003-7).
pub fn thread_start(id: u64, cwd: &str) -> String {
    json!({"id": id, "method": "thread/start", "params": {"cwd": cwd}}).to_string()
}

/// Send `text` to the bot as a new turn. `overrides` adds the bot's `model` and `effort`.
pub fn turn_start(id: u64, thread_id: &str, text: &str, overrides: &Value) -> String {
    let mut params = json!({"threadId": thread_id, "input": [{"type": "text", "text": text}]});
    if let (Some(params), Some(extra)) = (params.as_object_mut(), overrides.as_object()) {
        params.extend(extra.clone());
    }
    json!({"id": id, "method": "turn/start", "params": params}).to_string()
}

/// Answer an approval request with the PO's decision. `request_id` is the JSON id it came with.
pub fn approval_response(request_id: &str, approve: bool) -> String {
    let id: Value = serde_json::from_str(request_id).unwrap_or_else(|_| Value::String(request_id.to_string()));
    json!({"id": id, "result": {"decision": if approve { "accept" } else { "decline" }}}).to_string()
}

/// Maps one connection's output. Keeps each item's action so approvals and results can name it.
#[derive(Debug, Default)]
pub struct CodexAdapter {
    actions: HashMap<String, Action>,
    files: HashMap<String, Vec<String>>,
}

impl CodexAdapter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Map one stdout line into zero or more events. Never fails: unknown output becomes a `Warning`.
    pub fn map_line(&mut self, line: &str) -> Vec<BotEvent> {
        let line = line.trim();
        if line.is_empty() {
            return vec![];
        }
        let msg: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(e) => return vec![warning(format!("codex: not JSON ({e}): {}", short(line)))],
        };
        match (msg.get("id"), msg["method"].as_str()) {
            (Some(id), Some(method)) => self.request(&id.to_string(), method, &msg["params"]),
            (None, Some(method)) => self.notification(method, &msg["params"]),
            (Some(_), None) => response(&msg),
            (None, None) => vec![warning(format!("codex: message without id or method: {}", short(line)))],
        }
    }

    fn notification(&mut self, method: &str, p: &Value) -> Vec<BotEvent> {
        match method {
            "thread/started" => vec![BotEvent::SessionStarted { session_id: text(&p["thread"]["id"]), model: None }],
            "item/agentMessage/delta" => vec![BotEvent::TextDelta { text: text(&p["delta"]) }],
            "item/started" => self.item_started(&p["item"]).into_iter().collect(),
            "item/completed" => self.item_completed(&p["item"]),
            "item/fileChange/patchUpdated" => {
                if let Some(id) = p["itemId"].as_str() {
                    self.record_file_paths(id, &p["changes"]);
                } else {
                    self.files.clear();
                }
                vec![]
            }
            "turn/completed" => vec![turn_completed(&p["turn"])],
            "account/rateLimits/updated" => plan_usage(&p["rateLimits"]),
            "thread/tokenUsage/updated" => token_usage(&p["tokenUsage"]).into_iter().collect(),
            "error" if p["willRetry"] != true => vec![warning(format!("codex: {}", text(&p["error"]["message"])))],
            "warning" | "configWarning" | "deprecationNotice" => vec![warning(format!("codex: {}", text(&p["message"])))],
            _ if SERVER_NOTIFICATIONS.contains(&method) => vec![],
            _ => vec![warning(format!("codex: unknown notification `{method}`"))],
        }
    }

    fn request(&self, id: &str, method: &str, p: &Value) -> Vec<BotEvent> {
        let reason = p["reason"].as_str().map(str::to_string);
        let action = match method {
            "item/commandExecution/requestApproval" => Action::Command { command: text(&p["command"]) },
            "item/fileChange/requestApproval" => self.actions.get(&text(&p["itemId"])).cloned().unwrap_or(Action::Other { name: "file change".into() }),
            _ if SERVER_REQUESTS.contains(&method) => return vec![warning(format!("codex: request `{method}` is not supported yet"))],
            _ => return vec![warning(format!("codex: unknown request `{method}`"))],
        };
        vec![BotEvent::ApprovalRequested { request_id: id.to_string(), action, reason }]
    }

    pub fn file_paths(&self, item_id: &str) -> Option<&[String]> {
        self.files.get(item_id).map(Vec::as_slice)
    }

    fn record_file_paths(&mut self, item_id: &str, changes: &Value) {
        self.files.remove(item_id);
        let Some(changes) = changes.as_array() else { return };
        // Require the complete structured change list. A rename includes both ends.
        let paths = changes.iter().map(|change| {
            let path = change["path"].as_str()?.to_owned();
            let kind = &change["kind"];
            match kind["type"].as_str() {
                Some("update") => match kind.get("move_path").or_else(|| kind.get("movePath")).unwrap_or(&Value::Null) {
                    Value::String(target) => Some(vec![path, target.clone()]),
                    Value::Null => Some(vec![path]),
                    _ => None,
                },
                Some("add" | "delete") => Some(vec![path]),
                _ => None,
            }
        }).collect::<Option<Vec<_>>>();
        if let Some(paths) = paths {
            self.files.insert(item_id.to_owned(), paths.into_iter().flatten().collect());
        }
    }

    fn item_started(&mut self, item: &Value) -> Option<BotEvent> {
        let action = match item["type"].as_str()? {
            "reasoning" => return Some(BotEvent::Thinking),
            "commandExecution" => command_action(item),
            "fileChange" => Action::EditFile { path: changed_paths(item) },
            "mcpToolCall" | "dynamicToolCall" => Action::Other { name: text(&item["tool"]) },
            "webSearch" => Action::Search { query: text(&item["query"]) },
            _ => return None,
        };
        let call_id = text(&item["id"]);
        if item["type"] == "fileChange" {
            self.record_file_paths(&call_id, &item["changes"]);
        }
        self.actions.insert(call_id.clone(), action.clone());
        Some(BotEvent::ActionStarted { call_id, action })
    }

    fn item_completed(&mut self, item: &Value) -> Vec<BotEvent> {
        let call_id = text(&item["id"]);
        let (ok, output) = match item["type"].as_str().unwrap_or_default() {
            "agentMessage" => return vec![BotEvent::Text { text: text(&item["text"]) }],
            "commandExecution" => (item["status"] == "completed" && item["exitCode"].as_i64().unwrap_or(0) == 0, tail(&text(&item["aggregatedOutput"]))),
            "fileChange" | "mcpToolCall" | "dynamicToolCall" => (item["status"] == "completed", changed_paths(item)),
            "webSearch" => (true, String::new()),
            _ => return vec![],
        };
        self.files.remove(&call_id);
        let action = self.actions.remove(&call_id);
        let mut out = vec![BotEvent::ActionFinished { call_id, ok, output }];
        if item["status"] == "declined" {
            out.push(BotEvent::PermissionDenied { tool: item["type"].as_str().unwrap_or("?").to_string(), detail: action.map(describe).unwrap_or_default() });
        }
        out
    }
}

/// Codex parses each command into actions; a lone read or search reads better than the raw command.
fn command_action(item: &Value) -> Action {
    let command = text(&item["command"]);
    match item["commandActions"].as_array().map(Vec::as_slice) {
        Some([a]) if a["type"] == "read" => Action::ReadFile { path: text(&a["path"]) },
        Some([a]) if a["type"] == "search" && a["query"].is_string() => Action::Search { query: text(&a["query"]) },
        _ => Action::Command { command },
    }
}

fn changed_paths(item: &Value) -> String {
    let paths: Vec<&str> = item["changes"].as_array().into_iter().flatten().filter_map(|c| c["path"].as_str()).collect();
    paths.join(", ")
}

fn describe(action: Action) -> String {
    match action {
        Action::Command { command } => command,
        Action::EditFile { path } | Action::ReadFile { path } => path,
        Action::Search { query } => query,
        Action::Other { name } => name,
    }
}

/// `last` is the newest request: what the thread occupies in the model's context window now.
fn token_usage(usage: &Value) -> Option<BotEvent> {
    let used_tokens = usage["last"]["totalTokens"].as_u64().filter(|t| *t > 0);
    let window_tokens = usage["modelContextWindow"].as_u64().filter(|w| *w > 0);
    (used_tokens.is_some() || window_tokens.is_some()).then_some(BotEvent::ContextUsage { used_tokens, window_tokens })
}

/// From this percentage on a window counts as close to its limit.
const WARN_PERCENT: f64 = 80.0;

/// The account's primary and secondary limits. Codex names them by length, not by name.
pub fn plan_usage(limits: &Value) -> Vec<BotEvent> {
    let reached = limits["rateLimitReachedType"].as_str().is_some_and(|v| !v.is_empty());
    if reached && ["primary", "secondary"].iter().all(|k| limits[*k]["usedPercent"].as_f64().is_none_or(|used| used < 100.0)) {
        return [BotEvent::PlanUsage { window: "plan".into(), used_percent: None, resets_at_ms: None, status: LimitStatus::Rejected }]
            .into_iter().chain(["primary", "secondary"].iter().filter_map(|k| limit_window(&limits[*k], reached))).collect();
    }
    ["primary", "secondary"].iter().filter_map(|k| limit_window(&limits[*k], reached)).collect()
}

fn limit_window(w: &Value, reached: bool) -> Option<BotEvent> {
    let used = w["usedPercent"].as_f64()?.clamp(0.0, 100.0);
    let window = match w["windowDurationMins"].as_u64() {
        Some(300) => "five_hour".to_string(),
        Some(10_080) => "seven_day".to_string(),
        Some(mins) => format!("{mins}_minutes"),
        None => "plan".to_string(),
    };
    let status = if reached && used >= 100.0 {
        LimitStatus::Rejected
    } else if used >= WARN_PERCENT {
        LimitStatus::Warning
    } else {
        LimitStatus::Allowed
    };
    Some(BotEvent::PlanUsage { window, used_percent: Some(used), resets_at_ms: w["resetsAt"].as_u64().map(|s| s * 1000), status })
}

fn turn_completed(turn: &Value) -> BotEvent {
    let ok = turn["status"] == "completed";
    let error = &turn["error"];
    let message = error["message"].as_str().or(turn["status"].as_str()).unwrap_or("turn ended");
    let summary = match error["codexErrorInfo"].as_str() {
        Some("contextWindowExceeded") => format!("Context window exceeded: {message}"),
        Some("usageLimitExceeded") => format!("Usage limit exceeded: {message}"),
        _ => message.to_string(),
    };
    BotEvent::TurnCompleted { ok, summary, duration_ms: turn["durationMs"].as_u64(), cost_usd: None }
}

fn response(msg: &Value) -> Vec<BotEvent> {
    match msg["error"]["message"].as_str() {
        Some(message) => vec![warning(format!("codex: request {} failed: {message}", msg["id"]))],
        // Results of our own requests are read by the runtime that sent them, not shown.
        None => vec![],
    }
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

fn warning(message: String) -> BotEvent {
    BotEvent::Warning { message }
}

fn short(line: &str) -> String {
    line.chars().take(120).collect()
}

fn tail(output: &str) -> String {
    let lines: Vec<&str> = output.lines().collect();
    lines[lines.len().saturating_sub(OUTPUT_TAIL_LINES)..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codex_protocol::{COMMAND_ACTION_TYPES, ITEM_STATUSES, THREAD_ITEM_TYPES, TURN_STATUSES};

    const EDIT: &str = include_str!("../fixtures/codex/edit-and-test.jsonl");
    const DECLINED: &str = include_str!("../fixtures/codex/accept-declined.jsonl");

    fn replay(fixture: &str) -> Vec<BotEvent> {
        let mut adapter = CodexAdapter::new();
        fixture.lines().flat_map(|l| adapter.map_line(l)).collect()
    }

    #[test]
    fn codex_adapter_maps_an_edit_session() {
        let events = replay(EDIT);
        assert_eq!(events[0], BotEvent::SessionStarted { session_id: "019b0a5e-0000-7000-8000-00000000c0de".into(), model: None });
        let deltas: String = events.iter().filter_map(|e| if let BotEvent::TextDelta { text } = e { Some(text.as_str()) } else { None }).collect();
        assert_eq!(deltas, "I'll fix the token check.");
        let edit = Action::EditFile { path: "src/auth.rs".into() };
        let expected = [
            BotEvent::Thinking,
            BotEvent::Text { text: "I'll fix the token check.".into() },
            BotEvent::ActionStarted { call_id: "fc_1".into(), action: edit.clone() },
            BotEvent::ApprovalRequested { request_id: "0".into(), action: edit, reason: None },
            BotEvent::ActionFinished { call_id: "fc_1".into(), ok: true, output: "src/auth.rs".into() },
            BotEvent::ActionStarted { call_id: "cmd_1".into(), action: Action::Command { command: "cargo test auth".into() } },
            BotEvent::ActionFinished { call_id: "cmd_1".into(), ok: true, output: "running 4 tests\ntest result: ok. 4 passed".into() },
            BotEvent::ActionStarted { call_id: "cmd_2".into(), action: Action::ReadFile { path: "src/auth.rs".into() } },
        ];
        for e in &expected {
            assert!(events.contains(e), "missing {e:?} in {events:?}");
        }
        assert!(events.contains(&BotEvent::ContextUsage { used_tokens: Some(18_420), window_tokens: Some(272_000) }));
        assert_eq!(events.last(), Some(&BotEvent::TurnCompleted { ok: true, summary: "completed".into(), duration_ms: Some(9300), cost_usd: None }));
        assert!(!events.iter().any(|e| matches!(e, BotEvent::Warning { .. })), "{events:?}");
    }

    #[test]
    fn codex_adapter_reports_a_declined_accept() {
        let events = replay(DECLINED);
        let accept = Action::Command { command: "conclave accept ADR-0005".into() };
        assert!(events.contains(&BotEvent::ApprovalRequested { request_id: "\"req-7\"".into(), action: accept, reason: Some("Accept the ADR so the spec can start".into()) }));
        assert!(events.contains(&BotEvent::ActionFinished { call_id: "cmd_9".into(), ok: false, output: String::new() }));
        assert!(events.contains(&BotEvent::PermissionDenied { tool: "commandExecution".into(), detail: "conclave accept ADR-0005".into() }));
        assert!(!events.iter().any(|e| matches!(e, BotEvent::Warning { .. })), "a retried error is not a warning: {events:?}");
        assert_eq!(events.last(), Some(&BotEvent::TurnCompleted { ok: false, summary: "The PO must accept ADR-0005.".into(), duration_ms: Some(2100), cost_usd: None }));
    }

    #[test]
    fn codex_adapter_warns_on_unknown_output_instead_of_failing() {
        let mut a = CodexAdapter::new();
        assert!(matches!(a.map_line("not json").as_slice(), [BotEvent::Warning { .. }]));
        assert!(matches!(a.map_line(r#"{"method":"brand/new"}"#).as_slice(), [BotEvent::Warning { message }] if message.contains("brand/new")));
        assert!(matches!(a.map_line(r#"{"id":5,"method":"item/tool/requestUserInput","params":{}}"#).as_slice(), [BotEvent::Warning { message }] if message.contains("not supported")));
        assert!(matches!(a.map_line(r#"{"id":3,"error":{"code":-32600,"message":"bad thread"}}"#).as_slice(), [BotEvent::Warning { message }] if message.contains("bad thread")));
        assert!(a.map_line(r#"{"method":"account/rateLimits/updated","params":{}}"#).is_empty());
        let limits = r#"{"method":"account/rateLimits/updated","params":{"rateLimits":{"planType":"plus","primary":{"usedPercent":41,"windowDurationMins":300,"resetsAt":1796960000},"secondary":{"usedPercent":88,"windowDurationMins":10080,"resetsAt":1797400000}}}}"#;
        assert_eq!(
            a.map_line(limits),
            vec![
                BotEvent::PlanUsage { window: "five_hour".into(), used_percent: Some(41.0), resets_at_ms: Some(1_796_960_000_000), status: LimitStatus::Allowed },
                BotEvent::PlanUsage { window: "seven_day".into(), used_percent: Some(88.0), resets_at_ms: Some(1_797_400_000_000), status: LimitStatus::Warning },
            ]
        );
        assert!(a.map_line("  ").is_empty());
    }

    #[test]
    fn codex_adapter_writes_client_messages() {
        let init: Value = serde_json::from_str(&initialize(1, "0.1.0")).unwrap();
        assert_eq!((init["id"].as_u64(), init["method"].as_str()), (Some(1), Some("initialize")));
        assert!(init.get("jsonrpc").is_none(), "app-server messages omit the jsonrpc field");
        let turn: Value = serde_json::from_str(&turn_start(3, "thr", "Implement SPEC-0003 task 2", &json!({"model": "gpt-6-luna", "effort": "low"}))).unwrap();
        assert_eq!(turn["params"]["input"][0]["text"], "Implement SPEC-0003 task 2");
        assert_eq!((turn["params"]["model"].as_str(), turn["params"]["effort"].as_str()), (Some("gpt-6-luna"), Some("low")));
        let thread: Value = serde_json::from_str(&thread_start(2, "/repo/wt")).unwrap();
        assert_eq!(thread["params"]["cwd"], "/repo/wt");
        assert_eq!(initialized(), r#"{"method":"initialized"}"#);
        assert_eq!(approval_response("0", true), r#"{"id":0,"result":{"decision":"accept"}}"#);
        assert_eq!(approval_response("\"req-7\"", false), r#"{"id":"req-7","result":{"decision":"decline"}}"#);
        assert_eq!(ARGS, ["app-server"]);
    }

    /// The adapter and its fixtures only use names that exist in the pinned protocol.
    #[test]
    fn codex_adapter_matches_the_pinned_protocol() {
        let handled = ["thread/started", "item/agentMessage/delta", "item/started", "item/completed", "turn/completed", "error", "warning", "configWarning", "deprecationNotice"];
        assert!(handled.iter().all(|m| SERVER_NOTIFICATIONS.contains(m)));
        assert!(["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].iter().all(|m| SERVER_REQUESTS.contains(m)));
        for line in EDIT.lines().chain(DECLINED.lines()) {
            let msg: Value = serde_json::from_str(line).unwrap();
            if let Some(m) = msg["method"].as_str() {
                assert!(SERVER_NOTIFICATIONS.contains(&m) || SERVER_REQUESTS.contains(&m), "{m}");
            }
            let item = &msg["params"]["item"];
            if let Some(t) = item["type"].as_str() {
                assert!(THREAD_ITEM_TYPES.contains(&t), "{t}");
            }
            if let Some(s) = item["status"].as_str() {
                assert!(ITEM_STATUSES.contains(&s), "{s}");
            }
            for a in item["commandActions"].as_array().into_iter().flatten() {
                assert!(COMMAND_ACTION_TYPES.contains(&a["type"].as_str().unwrap()));
            }
            if let Some(s) = msg["params"]["turn"]["status"].as_str() {
                assert!(TURN_STATUSES.contains(&s), "{s}");
            }
        }
    }
}
