//! What each bot's current turn has reported so far, kept outside the webview.
//!
//! The webview builds its live state from `BotEvent`s as they arrive. When it loads again
//! (a language switch, a reload) that state is gone, and an approval a bot is still waiting
//! for would vanish with it. The app keeps the events here and the webview asks for them
//! when it starts.

use crate::event::{BotEvent, Envelope};
use std::collections::BTreeMap;

/// Events kept per bot. A turn that reports more keeps its most recent ones.
const KEEP: usize = 400;

#[derive(Default)]
pub struct Replay {
    turns: BTreeMap<String, Vec<Envelope>>,
}

impl Replay {
    /// Keep `env`. Text deltas are left out: the complete message follows them. The first
    /// event after a finished turn starts the next one.
    pub fn record(&mut self, env: &Envelope) {
        if matches!(env.event, BotEvent::TextDelta { .. }) {
            return;
        }
        let turn = self.turns.entry(env.bot.clone()).or_default();
        let finished = turn.iter().any(|e| matches!(e.event, BotEvent::TurnCompleted { .. }));
        // Usage and warnings can trail a finished turn; anything else belongs to a new one.
        let trails = matches!(env.event, BotEvent::ContextUsage { .. } | BotEvent::PlanUsage { .. } | BotEvent::Warning { .. });
        if finished && !trails {
            turn.clear();
        }
        if turn.len() == KEEP {
            turn.remove(0);
        }
        turn.push(env.clone());
    }

    /// Every kept event, bot by bot, each bot's in the order they happened.
    pub fn events(&self) -> Vec<Envelope> {
        self.turns.values().flatten().cloned().collect()
    }

    /// Forget everything: another repository has its own bots.
    pub fn clear(&mut self) {
        self.turns.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::event::Action;

    fn env(bot: &str, event: BotEvent) -> Envelope {
        Envelope::new(bot, event)
    }

    fn done() -> BotEvent {
        BotEvent::TurnCompleted { ok: true, summary: String::new(), duration_ms: None, cost_usd: None }
    }

    #[test]
    fn keeps_a_pending_approval_and_drops_deltas() {
        let mut replay = Replay::default();
        replay.record(&env("pm", BotEvent::SessionStarted { session_id: "s".into(), model: None }));
        replay.record(&env("pm", BotEvent::TextDelta { text: "Hel".into() }));
        replay.record(&env("pm", BotEvent::ApprovalRequested { request_id: "r1".into(), action: Action::Command { command: "npm test".into() }, reason: None }));
        let kept = replay.events();
        assert_eq!(kept.len(), 2);
        assert!(matches!(&kept[1].event, BotEvent::ApprovalRequested { request_id, .. } if request_id == "r1"));
    }

    #[test]
    fn a_new_turn_replaces_the_finished_one_but_usage_trails_it() {
        let mut replay = Replay::default();
        replay.record(&env("pm", BotEvent::Text { text: "first".into() }));
        replay.record(&env("pm", done()));
        replay.record(&env("pm", BotEvent::ContextUsage { used_tokens: Some(10), window_tokens: Some(100) }));
        assert_eq!(replay.events().len(), 3);
        replay.record(&env("qa", BotEvent::Thinking));
        replay.record(&env("pm", BotEvent::Thinking));
        let kept = replay.events();
        assert_eq!(kept.iter().filter(|e| e.bot == "pm").count(), 1);
        assert_eq!(kept.iter().filter(|e| e.bot == "qa").count(), 1);
        replay.clear();
        assert!(replay.events().is_empty());
    }

    #[test]
    fn a_long_turn_keeps_its_most_recent_events() {
        let mut replay = Replay::default();
        for i in 0..KEEP + 5 {
            replay.record(&env("be", BotEvent::Text { text: i.to_string() }));
        }
        let kept = replay.events();
        assert_eq!(kept.len(), KEEP);
        assert!(matches!(&kept[0].event, BotEvent::Text { text } if text == "5"));
    }
}
