//! `BotEvent`: the one event type both runtimes map into before anything reaches the UI
//! (R-0003-4). Serialized as JSON for the webview and for `.conclave/studio/events.jsonl`.

use serde::{Deserialize, Serialize};

/// Bump when a variant is added, or a variant or field changes meaning. Readers skip envelopes
/// with a newer version. v2 added `Paused` and `Resumed`; v3 added `ContextUsage`; v4 added `PlanUsage`;
/// v5 added `QuestionAsked`; v6 added `NextActions`; v7 added `RequestResolved`.
pub const BOT_EVENT_VERSION: u32 = 7;

/// What a bot run reports, whatever runtime it runs on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BotEvent {
    /// The runtime started or resumed a session. `session_id` resumes it later.
    SessionStarted { session_id: String, model: Option<String> },
    /// A piece of agent text, as it is written.
    TextDelta { text: String },
    /// A complete agent message.
    Text { text: String },
    /// The agent is reasoning; the text is not shown.
    Thinking,
    /// The agent started a tool call.
    ActionStarted { call_id: String, action: Action },
    /// A tool call finished. `output` keeps only the last lines.
    ActionFinished { call_id: String, ok: bool, output: String },
    /// The runtime asks the PO before it runs an action. Answered from the Decision inbox.
    ApprovalRequested { request_id: String, action: Action, reason: Option<String> },
    /// The bot asks the PO multiple-choice questions and waits for the answers. Answered from
    /// the Decision inbox.
    QuestionAsked { request_id: String, questions: Vec<Question> },
    /// The runner delivered a response to the exact pending request.
    RequestResolved { request_id: String },
    /// The runtime refused a tool call, for example `conclave accept` (BR-1).
    PermissionDenied { tool: String, detail: String },
    /// The next steps the bot proposed through the `next` tool, just before its turn ended
    /// (ADR-0005). Studio routes them; the bot doesn't pick who runs them.
    NextActions { actions: Vec<crate::route::Action> },
    /// The turn ended. `ok` is false when the runtime reported an error.
    TurnCompleted { ok: bool, summary: String, duration_ms: Option<u64>, cost_usd: Option<f64> },
    /// How full the run's context window is. Each runtime reports the two numbers at different
    /// moments, so either can be missing: the reader keeps the last value it saw for each.
    ContextUsage { used_tokens: Option<u64>, window_tokens: Option<u64> },
    /// Where the account stands against one limit of its plan, as the runtime reports it.
    /// `window` is `five_hour`, `seven_day` or the runtime's own name for another limit.
    /// `used_percent` (0 to 100) is missing when the runtime only says the limit is not reached.
    PlanUsage { window: String, used_percent: Option<f64>, resets_at_ms: Option<u64>, status: LimitStatus },
    /// The PO paused the run: its processes are suspended, nothing is lost.
    Paused,
    /// The PO resumed a paused run.
    Resumed,
    /// Output the adapter does not understand. Studio warns instead of crashing (ADR-0003).
    Warning { message: String },
}

/// One question a bot asks the PO, with the options it offers. The PO can also write an answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Question {
    pub question: String,
    /// A short label for the question.
    #[serde(default)]
    pub header: String,
    #[serde(default)]
    pub options: Vec<QuestionOption>,
    /// The PO may pick more than one option.
    #[serde(default, rename = "multiSelect")]
    pub multi_select: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QuestionOption {
    pub label: String,
    #[serde(default)]
    pub description: String,
}

/// How close the account is to a plan limit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LimitStatus {
    Allowed,
    /// Close to the limit.
    Warning,
    /// The limit was reached: runs fail until it resets.
    Rejected,
}

/// What a tool call does, so the avatar can say "editing auth.rs" or "running tests".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Action {
    Command { command: String },
    EditFile { path: String },
    ReadFile { path: String },
    Search { query: String },
    Other { name: String },
}

/// A `BotEvent` with its schema version and the bot that produced it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Envelope {
    pub v: u32,
    pub bot: String,
    pub event: BotEvent,
}

impl Envelope {
    pub fn new(bot: &str, event: BotEvent) -> Self {
        Envelope { v: BOT_EVENT_VERSION, bot: bot.to_string(), event }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_serializes_with_version_and_tagged_event() {
        let e = Envelope::new("backend", BotEvent::ActionStarted { call_id: "c1".into(), action: Action::EditFile { path: "src/auth.rs".into() } });
        let json = serde_json::to_value(&e).unwrap();
        assert_eq!(json["v"], BOT_EVENT_VERSION);
        assert_eq!(json["event"]["type"], "action_started");
        assert_eq!(json["event"]["action"]["kind"], "edit_file");
        assert_eq!(serde_json::from_value::<Envelope>(json).unwrap(), e);
    }
}
