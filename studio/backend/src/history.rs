//! Every bot's conversation, kept for as long as the repository keeps `.conclave/studio/`.
//!
//! `replay` keeps only each bot's current turn, so a reload still shows a pending approval.
//! This log keeps what each turn said and did, so the live feed and Bot detail can show
//! what happened before: `.conclave/studio/history/<bot>.jsonl`, one entry per line, ignored
//! by git like the rest of `.conclave/studio/` (R-0003-6). Text deltas, usage reports and
//! finished actions stay out: the complete message, and the action as it started, say it.

use crate::event::{BOT_EVENT_VERSION, BotEvent, Envelope};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// One thing a bot said or did, or what the PO asked it, and when.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub at_ms: u64,
    pub v: u32,
    pub bot: String,
    /// What the bot said or did. `None` on an entry that records what the PO asked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<BotEvent>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asked: Option<Asked>,
}

/// What the PO asked a bot to do, in the PO's words (not the prompt Studio built around them).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Asked {
    pub text: String,
    /// The document the PO asked about, from Document detail.
    #[serde(default)]
    pub about: Option<String>,
}

/// Write what the PO asked `bot`, before the run starts, and return the entry for the webview.
pub fn ask(studio: &Path, bot: &str, asked: Asked, at_ms: u64) -> Result<Entry> {
    let entry = Entry { at_ms, v: BOT_EVENT_VERSION, bot: bot.to_string(), event: None, asked: Some(asked) };
    write(studio, bot, std::slice::from_ref(&entry))?;
    Ok(entry)
}

/// Where the conversations of a repository's bots are kept.
pub fn dir(studio: &Path) -> PathBuf {
    studio.join("history")
}

/// Whether `event` belongs in the conversation.
pub fn keeps(event: &BotEvent) -> bool {
    matches!(
        event,
        BotEvent::SessionStarted { .. }
            | BotEvent::Text { .. }
            | BotEvent::ActionStarted { .. }
            | BotEvent::ApprovalRequested { .. }
            | BotEvent::RequestResolved { .. }
            | BotEvent::QuestionAsked { .. }
            | BotEvent::PermissionDenied { .. }
            | BotEvent::TurnCompleted { .. }
            | BotEvent::Warning { .. }
    )
}

/// Add `env` to its bot's conversation, if it belongs there. A bot's first entry brings the
/// turn an older Studio kept for it along, so nothing said before is lost. Call it before
/// `replay` saves the turn `env` may start.
pub fn append(studio: &Path, env: &Envelope, at_ms: u64) -> Result<()> {
    if !keeps(&env.event) {
        return Ok(());
    }
    write(studio, &env.bot, &[Entry { at_ms, v: env.v, bot: env.bot.clone(), event: Some(env.event.clone()), asked: None }])
}

/// Append `new` to `bot`'s conversation; its first entries bring the older kept turn along.
fn write(studio: &Path, bot: &str, new: &[Entry]) -> Result<()> {
    let dir = dir(studio);
    std::fs::create_dir_all(&dir).with_context(|| format!("cannot create {}", dir.display()))?;
    let path = dir.join(format!("{bot}.jsonl"));
    let mut entries = Vec::new();
    let kept = crate::replay::dir(studio).join(format!("{bot}.jsonl"));
    if !path.exists() && kept.exists() {
        entries = earlier_turn(&kept)?;
    }
    entries.extend_from_slice(new);
    let mut text = String::new();
    for entry in &entries {
        text.push_str(&serde_json::to_string(entry).context("cannot write a bot event as JSON")?);
        text.push('\n');
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(&path).with_context(|| format!("cannot open {}", path.display()))?;
    file.write_all(text.as_bytes()).with_context(|| format!("cannot write {}", path.display()))
}

/// The last `limit` entries of every bot, oldest first. A bot that has no conversation yet
/// but has a turn kept by an older Studio (`bots/<bot>.jsonl`) shows that turn, dated when
/// it was written. Entries from a newer Studio are skipped.
pub fn read(studio: &Path, limit: usize) -> Result<Vec<Entry>> {
    let mut out = Vec::new();
    let mut seen = Vec::new();
    for path in jsonl_files(&dir(studio))? {
        let text = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", path.display()))?;
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            let entry: Entry = serde_json::from_str(line).with_context(|| format!("{} has a line that is not a bot event", path.display()))?;
            if entry.v <= BOT_EVENT_VERSION {
                out.push(entry);
            }
        }
        seen.extend(path.file_stem().map(|s| s.to_string_lossy().into_owned()));
    }
    for path in jsonl_files(&crate::replay::dir(studio))? {
        if path.file_stem().is_some_and(|s| !seen.contains(&s.to_string_lossy().into_owned())) {
            out.extend(earlier_turn(&path)?);
        }
    }
    out.sort_by_key(|e| e.at_ms);
    Ok(out.split_off(out.len().saturating_sub(limit)))
}

/// The `.jsonl` files of `dir`, by name. None when it does not exist yet.
fn jsonl_files(dir: &Path) -> Result<Vec<PathBuf>> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e).with_context(|| format!("cannot read {}", dir.display())),
    };
    let mut out = Vec::new();
    for entry in entries {
        let path = entry.with_context(|| format!("cannot read {}", dir.display()))?.path();
        if path.extension().is_some_and(|ext| ext == "jsonl") {
            out.push(path);
        }
    }
    out.sort();
    Ok(out)
}

/// A turn an older Studio kept, as conversation entries dated by the file's last write.
fn earlier_turn(path: &Path) -> Result<Vec<Entry>> {
    let modified = std::fs::metadata(path).and_then(|m| m.modified()).with_context(|| format!("cannot read the date of {}", path.display()))?;
    let at_ms = modified.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let text = std::fs::read_to_string(path).with_context(|| format!("cannot read {}", path.display()))?;
    let mut out = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let env: Envelope = serde_json::from_str(line).with_context(|| format!("{} has a line that is not a bot event", path.display()))?;
        if env.v <= BOT_EVENT_VERSION && keeps(&env.event) {
            out.push(Entry { at_ms, v: env.v, bot: env.bot, event: Some(env.event), asked: None });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn studio(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-studio-history-{name}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).unwrap();
        }
        dir
    }

    fn text(bot: &str, t: &str) -> Envelope {
        Envelope::new(bot, BotEvent::Text { text: t.into() })
    }

    #[test]
    fn keeps_every_turn_of_every_bot_in_order() {
        let s = studio("order");
        append(&s, &text("pm", "first"), 10).unwrap();
        append(&s, &Envelope::new("pm", BotEvent::TextDelta { text: "fi".into() }), 11).unwrap();
        append(&s, &text("tech_lead", "second"), 20).unwrap();
        append(&s, &Envelope::new("pm", BotEvent::TurnCompleted { ok: true, summary: String::new(), duration_ms: None, cost_usd: None }), 30).unwrap();
        append(&s, &text("pm", "next turn"), 40).unwrap();
        let all = read(&s, 100).unwrap();
        let said: Vec<(u64, &str)> = all.iter().map(|e| (e.at_ms, e.bot.as_str())).collect();
        assert_eq!(said, [(10, "pm"), (20, "tech_lead"), (30, "pm"), (40, "pm")]);
        assert_eq!(read(&s, 2).unwrap().iter().map(|e| e.at_ms).collect::<Vec<_>>(), [30, 40]);
        std::fs::remove_dir_all(&s).unwrap();
    }

    #[test]
    fn a_turn_an_older_studio_kept_starts_the_bots_conversation() {
        let s = studio("older");
        let turns = crate::replay::dir(&s);
        std::fs::create_dir_all(&turns).unwrap();
        let line = serde_json::to_string(&text("pm", "Todo salió bien")).unwrap();
        std::fs::write(turns.join("pm.jsonl"), format!("{line}\n")).unwrap();
        let all = read(&s, 100).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].event, Some(BotEvent::Text { text: "Todo salió bien".into() }));
        append(&s, &text("pm", "new"), u64::MAX).unwrap();
        std::fs::write(turns.join("pm.jsonl"), "").unwrap();
        let said: Vec<BotEvent> = read(&s, 100).unwrap().into_iter().filter_map(|e| e.event).collect();
        assert_eq!(said, [BotEvent::Text { text: "Todo salió bien".into() }, BotEvent::Text { text: "new".into() }]);
        std::fs::remove_dir_all(&s).unwrap();
    }

    #[test]
    fn what_the_po_asked_comes_before_the_answer() {
        let s = studio("asked");
        let asked = Asked { text: "Explain the rules".into(), about: Some("ADR-0001".into()) };
        let entry = ask(&s, "tech_lead", asked.clone(), 10).unwrap();
        append(&s, &text("tech_lead", "R-0001-1 says…"), 20).unwrap();
        let all = read(&s, 100).unwrap();
        assert_eq!(all[0], entry);
        assert_eq!((all[0].asked.as_ref(), all[1].event.is_some()), (Some(&asked), true));
        std::fs::remove_dir_all(&s).unwrap();
    }
}
