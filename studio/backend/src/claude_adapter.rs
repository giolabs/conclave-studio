//! Claude Code runtime: `claude -p` in stream-json mode (R-0003-2), mapped into `BotEvent`s.
//!
//! Each stdout line is one JSON message: `system` (init), `stream_event` (partial text),
//! `assistant` (complete content blocks), `user` (tool results) and `result` (end of turn).

use crate::event::{Action, BotEvent, LimitStatus};
use serde_json::{Value, json};

/// Flags for every Claude Code bot run. The prompt goes to stdin as stream-json.
pub const ARGS: &[&str] = &[
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
];

/// Lines kept from the end of a tool result.
const OUTPUT_TAIL_LINES: usize = 10;

/// One stdin line that sends `text` to the bot as a user turn.
pub fn user_message(text: &str) -> String {
    json!({"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": text}]}}).to_string()
}

/// Map one stdout line into zero or more events. Never fails: unknown output becomes a `Warning`.
pub fn map_line(line: &str) -> Vec<BotEvent> {
    let line = line.trim();
    if line.is_empty() {
        return vec![];
    }
    let msg: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => return vec![warning(format!("claude: not JSON ({e}): {}", short(line)))],
    };
    match msg["type"].as_str().unwrap_or("") {
        "system" => system(&msg),
        "stream_event" => stream_event(&msg["event"]),
        "assistant" => blocks(&msg["message"]["content"]).filter_map(assistant_block).chain(step_usage(&msg)).collect(),
        "user" => blocks(&msg["message"]["content"]).filter_map(tool_result).collect(),
        "result" => result(&msg),
        "rate_limit_event" => plan_usage(&msg["rate_limit_info"]).into_iter().collect(),
        other => vec![warning(format!("claude: unknown message type `{other}`"))],
    }
}

fn system(msg: &Value) -> Vec<BotEvent> {
    if msg["subtype"] != "init" {
        // Other system messages (hooks, compaction, retries) don't change what the bot is doing.
        return vec![];
    }
    let session_id = msg["session_id"].as_str().unwrap_or_default().to_string();
    vec![BotEvent::SessionStarted { session_id, model: str_field(msg, "model") }]
}

fn stream_event(event: &Value) -> Vec<BotEvent> {
    let delta = &event["delta"];
    if event["type"] == "content_block_delta" && delta["type"] == "text_delta" {
        let text = delta["text"].as_str().unwrap_or_default();
        if !text.is_empty() {
            return vec![BotEvent::TextDelta { text: text.to_string() }];
        }
    }
    vec![]
}

fn assistant_block(block: &Value) -> Option<BotEvent> {
    match block["type"].as_str()? {
        "text" => Some(BotEvent::Text { text: block["text"].as_str()?.to_string() }),
        "thinking" | "redacted_thinking" => Some(BotEvent::Thinking),
        "tool_use" => {
            let call_id = block["id"].as_str()?.to_string();
            Some(BotEvent::ActionStarted { call_id, action: action(block["name"].as_str()?, &block["input"]) })
        }
        other => Some(warning(format!("claude: unknown content block `{other}`"))),
    }
}

/// Name the action the way the PO reads it: which command, which file, which search.
/// The action a Claude Code tool call stands for.
pub fn action(tool: &str, input: &Value) -> Action {
    let field = |k: &str| input[k].as_str().map(str::to_string);
    let found = match tool {
        "Bash" => field("command").map(|command| Action::Command { command }),
        "Edit" | "MultiEdit" | "Write" => field("file_path").map(|path| Action::EditFile { path }),
        "NotebookEdit" => field("notebook_path").map(|path| Action::EditFile { path }),
        "Read" => field("file_path").map(|path| Action::ReadFile { path }),
        "Grep" | "Glob" => field("pattern").map(|query| Action::Search { query }),
        _ => None,
    };
    found.unwrap_or_else(|| Action::Other { name: tool.to_string() })
}

fn tool_result(block: &Value) -> Option<BotEvent> {
    if block["type"] != "tool_result" {
        return None;
    }
    let call_id = block["tool_use_id"].as_str()?.to_string();
    let ok = !block["is_error"].as_bool().unwrap_or(false);
    Some(BotEvent::ActionFinished { call_id, ok, output: tail(&result_text(&block["content"])) })
}

/// Tool result content is either a string or a list of content blocks.
fn result_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// Tokens the model read and wrote in this step: what the conversation occupies in its context
/// window now. Subagent steps have a context of their own and are left out.
fn step_usage(msg: &Value) -> Option<BotEvent> {
    if !msg["parent_tool_use_id"].is_null() {
        return None;
    }
    let usage = &msg["message"]["usage"];
    let used: u64 = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"].iter().filter_map(|k| usage[k].as_u64()).sum();
    (used > 0).then_some(BotEvent::ContextUsage { used_tokens: Some(used), window_tokens: None })
}

/// The context window of the model that did most of the run, from the result's `modelUsage`.
fn window(msg: &Value) -> Option<BotEvent> {
    let read = |m: &Value| ["inputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"].iter().filter_map(|k| m[k].as_u64()).sum::<u64>();
    let main = msg["modelUsage"].as_object()?.values().max_by_key(|m| read(m))?;
    let window_tokens = main["contextWindow"].as_u64().filter(|w| *w > 0)?;
    Some(BotEvent::ContextUsage { used_tokens: None, window_tokens: Some(window_tokens) })
}

/// The plan limit the CLI reports with a request: which window, how much is used when it says
/// so (a 0 to 1 fraction), and when it resets (Unix seconds).
fn plan_usage(info: &Value) -> Option<BotEvent> {
    let status = match info["status"].as_str()? {
        "allowed" => LimitStatus::Allowed,
        "allowed_warning" => LimitStatus::Warning,
        "rejected" => LimitStatus::Rejected,
        _ => return None,
    };
    Some(BotEvent::PlanUsage {
        window: info["rateLimitType"].as_str().unwrap_or("plan").to_string(),
        used_percent: info["utilization"].as_f64().map(|u| (u * 100.0).clamp(0.0, 100.0)),
        resets_at_ms: info["resetsAt"].as_u64().map(|s| s * 1000),
        status,
    })
}

fn result(msg: &Value) -> Vec<BotEvent> {
    let mut out: Vec<BotEvent> = msg["permission_denials"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|d| BotEvent::PermissionDenied {
            tool: d["tool_name"].as_str().unwrap_or("?").to_string(),
            detail: denial_detail(&d["tool_input"]),
        })
        .collect();
    out.extend(window(msg));
    let ok = msg["subtype"] == "success" && !msg["is_error"].as_bool().unwrap_or(false);
    let summary = match str_field(msg, "result") {
        Some(text) if !text.is_empty() => text,
        _ => msg["errors"].as_array().into_iter().flatten().find_map(Value::as_str)
            .or_else(|| msg["subtype"].as_str()).unwrap_or("result").to_string(),
    };
    if let Some(output) = msg.get("structured_output").filter(|value| ok && !value.is_null()) {
        out.push(BotEvent::Text { text: output.to_string() });
    }
    out.push(BotEvent::TurnCompleted { ok, summary, duration_ms: msg["duration_ms"].as_u64(), cost_usd: msg["total_cost_usd"].as_f64() });
    out
}

/// The denied command or file, else the raw tool input.
fn denial_detail(input: &Value) -> String {
    ["command", "file_path", "pattern"].iter().find_map(|k| str_field(input, k)).unwrap_or_else(|| input.to_string())
}

fn blocks(content: &Value) -> impl Iterator<Item = &Value> {
    content.as_array().into_iter().flatten()
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    v[key].as_str().map(str::to_string)
}

fn warning(message: String) -> BotEvent {
    BotEvent::Warning { message }
}

fn short(line: &str) -> String {
    line.chars().take(120).collect()
}

fn tail(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(OUTPUT_TAIL_LINES)..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn replay(fixture: &str) -> Vec<BotEvent> {
        fixture.lines().flat_map(map_line).collect()
    }

    #[test]
    fn claude_adapter_maps_an_edit_session() {
        let events = replay(include_str!("../fixtures/claude/edit-file.jsonl"));
        assert_eq!(events.first(), Some(&BotEvent::SessionStarted { session_id: "5b1c2f7e-0000-4000-8000-000000000001".into(), model: Some("claude-sonnet-4-5".into()) }));
        let deltas: String = events.iter().filter_map(|e| if let BotEvent::TextDelta { text } = e { Some(text.as_str()) } else { None }).collect();
        assert_eq!(deltas, "I'll fix the token check.");
        assert!(events.contains(&BotEvent::Thinking));
        assert!(events.contains(&BotEvent::ActionStarted { call_id: "toolu_01".into(), action: Action::EditFile { path: "src/auth.rs".into() } }));
        assert!(events.contains(&BotEvent::ActionStarted { call_id: "toolu_02".into(), action: Action::Command { command: "cargo test auth".into() } }));
        assert!(events.contains(&BotEvent::ActionFinished { call_id: "toolu_02".into(), ok: true, output: "test result: ok. 4 passed".into() }));
        let Some(BotEvent::TurnCompleted { ok, summary, duration_ms, .. }) = events.last() else { panic!("no TurnCompleted: {events:?}") };
        assert!(*ok);
        assert_eq!((summary.as_str(), *duration_ms), ("Fixed the token check; tests pass.", Some(18342)));
        assert!(!events.iter().any(|e| matches!(e, BotEvent::Warning { .. })), "{events:?}");
    }

    #[test]
    fn claude_adapter_reports_context_usage_and_the_window() {
        let events = replay(include_str!("../fixtures/claude/edit-file.jsonl"));
        let usage: Vec<&BotEvent> = events.iter().filter(|e| matches!(e, BotEvent::ContextUsage { .. })).collect();
        assert_eq!(usage.first(), Some(&&BotEvent::ContextUsage { used_tokens: Some(21_450), window_tokens: None }));
        assert_eq!(usage.last(), Some(&&BotEvent::ContextUsage { used_tokens: None, window_tokens: Some(200_000) }));
        let subagent = r#"{"type":"assistant","parent_tool_use_id":"toolu_9","message":{"content":[],"usage":{"input_tokens":900}}}"#;
        assert!(map_line(subagent).is_empty());
    }

    #[test]
    fn claude_adapter_reports_plan_limits() {
        let warn = r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","resetsAt":1796960000,"rateLimitType":"five_hour","utilization":0.82},"uuid":"u","session_id":"s"}"#;
        assert_eq!(map_line(warn), vec![BotEvent::PlanUsage { window: "five_hour".into(), used_percent: Some(82.0), resets_at_ms: Some(1_796_960_000_000), status: LimitStatus::Warning }]);
        let bare = r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1796960000,"rateLimitType":"seven_day"}}"#;
        assert_eq!(map_line(bare), vec![BotEvent::PlanUsage { window: "seven_day".into(), used_percent: None, resets_at_ms: Some(1_796_960_000_000), status: LimitStatus::Allowed }]);
        assert!(map_line(r#"{"type":"rate_limit_event","rate_limit_info":{}}"#).is_empty());
    }

    #[test]
    fn claude_adapter_reports_a_denied_accept() {
        let events = replay(include_str!("../fixtures/claude/accept-denied.jsonl"));
        assert!(events.contains(&BotEvent::ActionFinished { call_id: "toolu_11".into(), ok: false, output: "Permission to use Bash with command conclave accept ADR-0005 has been denied.".into() }));
        assert!(events.contains(&BotEvent::PermissionDenied { tool: "Bash".into(), detail: "conclave accept ADR-0005".into() }));
        assert!(matches!(events.last(), Some(BotEvent::TurnCompleted { ok: true, .. })));
    }

    #[test]
    fn claude_adapter_marks_error_results_as_failed() {
        let events = replay(include_str!("../fixtures/claude/max-turns.jsonl"));
        assert_eq!(events.last(), Some(&BotEvent::TurnCompleted { ok: false, summary: "Reached maximum number of turns (20)".into(), duration_ms: Some(90210), cost_usd: Some(0.42) }));
    }

    #[test]
    fn claude_adapter_warns_on_unknown_output_instead_of_failing() {
        assert!(matches!(map_line("not json").as_slice(), [BotEvent::Warning { .. }]));
        assert!(matches!(map_line(r#"{"type":"brand_new"}"#).as_slice(), [BotEvent::Warning { message }] if message.contains("brand_new")));
        assert!(map_line(r#"{"type":"system","subtype":"compact_boundary"}"#).is_empty());
        assert!(map_line("   ").is_empty());
    }

    #[test]
    fn claude_adapter_writes_stream_json_user_turns() {
        let line: Value = serde_json::from_str(&user_message("Write the spec for ADR-0005")).unwrap();
        assert_eq!(line["type"], "user");
        assert_eq!(line["message"]["content"][0]["text"], "Write the spec for ADR-0005");
        assert!(ARGS.windows(2).any(|w| w == ["--input-format", "stream-json"]));
    }

    #[test]
    fn claude_adapter_keeps_the_tail_of_long_tool_output() {
        let block = json!({"type": "tool_result", "tool_use_id": "t", "content": [{"type": "text", "text": (1..=30).map(|n| n.to_string()).collect::<Vec<_>>().join("\n")}]});
        let Some(BotEvent::ActionFinished { output, .. }) = tool_result(&block) else { panic!() };
        assert_eq!(output.lines().count(), OUTPUT_TAIL_LINES);
        assert!(output.starts_with("21"));
    }
}
