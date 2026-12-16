//! Snapshots for a Product Owner's request to complete a draft's placeholders.
use crate::board;
use crate::inbox;
use crate::pipeline::{Card, Role, Stage, Step, advance, log::{HandoffLog, studio_dir}};
use anyhow::{Context, Result, bail};
use conclave::index::Index;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

const MAX_DOCUMENT_BYTES: usize = 512 * 1024;
const MAX_PATCH_BYTES: usize = 48 * 1024;

#[derive(Clone, Debug)]
pub struct ReviewRun {
    id: String,
    path: String,
    before: String,
    pub author: Role,
    started_at: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Running,
    Complete,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Review {
    pub outcome: Outcome,
    pub started_at: u64,
    pub finished_at: Option<u64>,
    pub patch: String,
    pub truncated: bool,
    pub error: Option<String>,
}

fn directory(root: &Path) -> PathBuf {
    root.join(crate::pipeline::log::STUDIO_DIR).join("grey-reviews")
}

fn key(id: &str) -> String {
    id.bytes().map(|byte| format!("{byte:02x}")).collect()
}

fn save(root: &Path, id: &str, review: &Review) -> Result<()> {
    studio_dir(root)?;
    let directory = directory(root);
    std::fs::create_dir_all(&directory)?;
    let mut temp = tempfile::NamedTempFile::new_in(&directory)?;
    serde_json::to_writer(temp.as_file_mut(), review)?;
    temp.persist(directory.join(key(id)))?;
    Ok(())
}

pub fn load(root: &Path, id: &str) -> Result<Option<Review>> {
    if id.len() > 96 {
        return Ok(None);
    }
    match std::fs::read(directory(root).join(key(id))) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

impl ReviewRun {
    pub fn prepare(root: &Path, id: &str, now: u64) -> Result<Self> {
        if id.is_empty() || id.len() > 96 {
            bail!("invalid document identifier for review");
        }
        let item = inbox::inbox(root)?.into_iter().find(|item| item.card.id == id)
            .context("the document no longer needs your decision")?;
        if item.unresolved.is_empty() || !matches!(item.card.stage, Stage::Adr | Stage::Spec | Stage::Idea) {
            bail!("the document has no placeholders to complete");
        }
        let index = Index::build(root)?;
        let doc = inbox::find(&index, id)?;
        let before = std::fs::read_to_string(root.join(&doc.path))?;
        if before.len() > MAX_DOCUMENT_BYTES {
            bail!("the document is too large to capture for review");
        }
        Ok(Self { id: id.to_string(), path: doc.path.clone(), before, author: item.author, started_at: now })
    }

    pub fn start(&self, root: &Path) -> Result<()> {
        save(root, &self.id, &Review {
            outcome: Outcome::Running, started_at: self.started_at, finished_at: None,
            patch: String::new(), truncated: false, error: None,
        })
    }

    pub fn finish(&self, root: &Path, error: Option<&str>, now: u64) -> Result<()> {
        let result = self.changes(root);
        let (patch, truncated, error) = match result {
            Ok((patch, truncated)) => (patch, truncated, error.map(str::to_string)),
            Err(capture) => (String::new(), false, Some(format!("{capture:#}"))),
        };
        let outcome = if error.is_some() { Outcome::Failed } else { Outcome::Complete };
        let review = Review { outcome, started_at: self.started_at, finished_at: Some(now), patch, truncated, error };
        let handoff = if review.patch.is_empty() { Ok(()) } else { self.return_to_po(root, now) };
        save(root, &self.id, &review)?;
        handoff
    }

    fn changes(&self, root: &Path) -> Result<(String, bool)> {
        let after = std::fs::read_to_string(root.join(&self.path)).context("cannot read the document after review")?;
        if self.before == after {
            return Ok((String::new(), false));
        }
        if after.len() > MAX_DOCUMENT_BYTES {
            bail!("the edited document is too large to compare");
        }
        let files = tempfile::tempdir()?;
        let before = files.path().join("before.md");
        let edited = files.path().join("after.md");
        std::fs::write(&before, &self.before)?;
        std::fs::write(&edited, after)?;
        let output = Command::new("git")
            .args(["diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--"])
            .arg(before).arg(edited).output().context("could not compare the reviewed Markdown")?;
        if output.status.code() != Some(1) {
            bail!("Git could not compare the reviewed Markdown");
        }
        let diff = String::from_utf8(output.stdout)?;
        let lines = diff.lines().skip_while(|line| !line.starts_with("@@"));
        let mut patch = String::new();
        for line in lines {
            if patch.len() + line.len() + 1 > MAX_PATCH_BYTES {
                return Ok((patch, true));
            }
            patch.push_str(line);
            patch.push('\n');
        }
        Ok((patch, false))
    }

    fn return_to_po(&self, root: &Path, now: u64) -> Result<()> {
        let snapshot = board::snapshot(root)?;
        let Some(card) = snapshot.cards.iter().find(|card| card.id == self.id) else { return Ok(()) };
        if !matches!(card.stage, Stage::Adr | Stage::Spec) || card.holder != self.author
            || snapshot.activity.iter().any(|a| a.handoff.artifact == self.id && a.handoff.at_ms >= self.started_at)
        {
            return Ok(());
        }
        let current = Card { artifact: card.id.clone(), stage: card.stage, holder: card.holder, implementer: card.implementer };
        let (_, handoff) = advance(&current, &Step::Finished, 0, now)?;
        HandoffLog::open(root)?.append(&handoff)
    }
}
