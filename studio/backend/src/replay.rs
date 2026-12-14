//! What each bot's current turn has reported so far, kept outside the webview.
//!
//! The webview builds its live state from `BotEvent`s as they arrive. When it loads again
//! (a language switch, a reload) that state is gone, and an approval a bot is still waiting
//! for would vanish with it. The app keeps the events here and the webview asks for them
//! when it starts.
//!
//! Each turn is also written to `.conclave/studio/bots/<bot>.jsonl` (ignored by git,
//! R-0003-6), so a bot's last messages and its session survive quitting the app. A turn the
//! app was closed in the middle of is marked as interrupted when it is read back: its
//! process is gone, but its Claude Code session can be continued.

use crate::event::{BOT_EVENT_VERSION, BotEvent, Envelope};
use anyhow::{Context, Result};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// What an interrupted turn says, in the run's own failed `TurnCompleted`.
pub const INTERRUPTED: &str = "Conclave Studio closed while this run was working. Its conversation is kept: continue it from Bot detail.";

/// Where the turns of a repository's bots are kept.
pub fn dir(studio: &Path) -> PathBuf {
    studio.join("bots")
}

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

    /// The kept events of `bot`'s current turn.
    pub fn turn(&self, bot: &str) -> &[Envelope] {
        self.turns.get(bot).map_or(&[], Vec::as_slice)
    }

    /// The Claude Code or Codex session of `bot`'s last turn, to continue it.
    pub fn session(&self, bot: &str) -> Option<String> {
        self.turn(bot).iter().rev().find_map(|e| match &e.event {
            BotEvent::SessionStarted { session_id, .. } if !session_id.is_empty() => Some(session_id.clone()),
            _ => None,
        })
    }

    /// Write `bot`'s current turn to `dir`, one envelope per line.
    pub fn save(&self, dir: &Path, bot: &str) -> Result<()> {
        std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
        let mut text = String::new();
        for env in self.turn(bot) {
            text.push_str(&serde_json::to_string(env).context("cannot write a bot event as JSON")?);
            text.push('\n');
        }
        let path = dir.join(format!("{bot}.jsonl"));
        std::fs::write(&path, text).with_context(|| format!("cannot write {}", path.display()))
    }

    /// Read the turns kept in `dir`. A turn without its `TurnCompleted` was cut off when the
    /// app closed: it gets a failed one saying so. Envelopes from a newer Studio are skipped.
    pub fn load(dir: &Path) -> Result<Replay> {
        let mut replay = Replay::default();
        let entries = match std::fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(replay),
            Err(e) => return Err(e).with_context(|| format!("cannot read {}", dir.display())),
        };
        for entry in entries {
            let path = entry.with_context(|| format!("cannot read {}", dir.display()))?.path();
            if path.extension().is_some_and(|ext| ext == "jsonl") {
                replay.load_turn(&path)?;
            }
        }
        Ok(replay)
    }

    fn load_turn(&mut self, path: &Path) -> Result<()> {
        let text = std::fs::read_to_string(path).with_context(|| format!("cannot read {}", path.display()))?;
        let mut turn = Vec::new();
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            let env: Envelope = serde_json::from_str(line).with_context(|| format!("{} has a line that is not a bot event", path.display()))?;
            if env.v <= BOT_EVENT_VERSION {
                turn.push(env);
            }
        }
        let Some(bot) = turn.first().map(|e| e.bot.clone()) else { return Ok(()) };
        if !turn.iter().any(|e| matches!(e.event, BotEvent::TurnCompleted { .. })) {
            turn.push(Envelope::new(&bot, BotEvent::TurnCompleted { ok: false, summary: INTERRUPTED.into(), duration_ms: None, cost_usd: None }));
        }
        self.turns.insert(bot, turn);
        Ok(())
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
    fn a_turn_cut_off_by_quitting_is_read_back_as_interrupted_with_its_session() {
        let dir = std::env::temp_dir().join(format!("conclave-replay-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut replay = Replay::default();
        replay.record(&env("pm", BotEvent::SessionStarted { session_id: "s-pm".into(), model: None }));
        replay.record(&env("pm", BotEvent::Text { text: "Two questions first.".into() }));
        replay.record(&env("qa", BotEvent::Text { text: "done".into() }));
        replay.record(&env("qa", done()));
        replay.save(&dir, "pm").unwrap();
        replay.save(&dir, "qa").unwrap();

        let back = Replay::load(&dir).unwrap();
        assert_eq!(back.session("pm").as_deref(), Some("s-pm"));
        let pm = back.turn("pm");
        assert_eq!(pm.len(), 3);
        assert!(matches!(&pm[2].event, BotEvent::TurnCompleted { ok: false, summary, .. } if summary == INTERRUPTED));
        assert_eq!(back.turn("qa").len(), 2, "a finished turn is read back as it was");
        assert!(Replay::load(&dir.join("missing")).unwrap().events().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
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
