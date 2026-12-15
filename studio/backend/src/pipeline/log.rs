//! The handoff log: `.conclave/studio/events.jsonl`, one JSON entry per line (BR-5).
//!
//! Studio's own state lives in `.conclave/studio/`, which ignores itself in git (R-0003-6).
//! The board is rebuilt from documents plus this log, so deleting it loses no decision (BR-2).

use super::{Card, Handoff, Role, Stage};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const STUDIO_DIR: &str = ".conclave/studio";
pub const LOG_FILE: &str = "events.jsonl";

/// One line of the log. Other entry types may share the file; readers skip what they don't know.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Entry {
    Handoff(Handoff),
    /// The PO answered a grey zone in the Decision inbox. The bot gets the note next turn (BR-3).
    Decision(Decision),
    #[serde(other)]
    Other,
}

/// `.conclave/studio/` under `root`, created with a `.gitignore` that ignores everything in it.
pub fn studio_dir(root: &Path) -> Result<PathBuf> {
    let dir = root.join(STUDIO_DIR);
    std::fs::create_dir_all(&dir).with_context(|| format!("cannot create {}", dir.display()))?;
    let ignore = dir.join(".gitignore");
    if !ignore.exists() {
        std::fs::write(&ignore, "# Conclave Studio runtime state (ADR-0003, R-0003-6). Not versioned.\n*\n")
            .with_context(|| format!("cannot write {}", ignore.display()))?;
    }
    Ok(dir)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Decision {
    pub artifact: String,
    pub question: String,
    pub option: String,
    pub note: Option<String>,
    pub at_ms: u64,
}

pub struct HandoffLog {
    path: PathBuf,
}

impl HandoffLog {
    pub fn open(root: &Path) -> Result<Self> {
        Ok(HandoffLog { path: studio_dir(root)?.join(LOG_FILE) })
    }

    pub fn append(&self, handoff: &Handoff) -> Result<()> {
        self.write(&Entry::Handoff(handoff.clone()))
    }

    pub fn append_decision(&self, decision: &Decision) -> Result<()> {
        self.write(&Entry::Decision(decision.clone()))
    }

    fn write(&self, entry: &Entry) -> Result<()> {
        let mut line = serde_json::to_string(entry)?;
        line.push('\n');
        let mut f = OpenOptions::new().create(true).append(true).open(&self.path).with_context(|| format!("cannot open {}", self.path.display()))?;
        f.write_all(line.as_bytes()).with_context(|| format!("cannot append to {}", self.path.display()))
    }

    /// Every entry, oldest first. A missing log is an empty one; a broken line is an error.
    pub fn entries(&self) -> Result<Vec<Entry>> {
        let raw = match std::fs::read_to_string(&self.path) {
            Ok(raw) => raw,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(e).with_context(|| format!("cannot read {}", self.path.display())),
        };
        raw.lines()
            .enumerate()
            .filter(|(_, l)| !l.trim().is_empty())
            .map(|(i, line)| serde_json::from_str(line).with_context(|| format!("{}:{}: not a log entry", self.path.display(), i + 1)))
            .collect()
    }

    pub fn handoffs(&self) -> Result<Vec<Handoff>> {
        Ok(self.entries()?.into_iter().filter_map(|e| if let Entry::Handoff(h) = e { Some(h) } else { None }).collect())
    }

    pub fn decisions(&self) -> Result<Vec<Decision>> {
        Ok(self.entries()?.into_iter().filter_map(|e| if let Entry::Decision(d) = e { Some(d) } else { None }).collect())
    }
}

/// Where each artifact is now, from its handoffs in order: the last one wins.
pub fn cards(handoffs: &[Handoff]) -> Vec<Card> {
    let mut by_artifact: BTreeMap<&str, Card> = BTreeMap::new();
    for h in handoffs {
        let previous = by_artifact.get(h.artifact.as_str()).and_then(|c| c.implementer);
        let assigned = (h.stage == Stage::Tasks && h.to.implements_tasks()).then_some(h.to);
        let implementer = assigned.or(previous).filter(|_| keeps_implementer(h.stage));
        by_artifact.insert(&h.artifact, Card { artifact: h.artifact.clone(), stage: h.stage, holder: h.to, implementer });
    }
    by_artifact.into_values().collect()
}

fn keeps_implementer(stage: Stage) -> bool {
    matches!(stage, Stage::Tasks | Stage::Code | Stage::Review | Stage::Done)
}

/// Cards waiting for the PO: the Decision inbox and the pulsing items on the board.
pub fn waiting_for_po(cards: &[Card]) -> Vec<&Card> {
    cards.iter().filter(|c| c.holder == Role::Po && c.stage != Stage::Done).collect()
}
