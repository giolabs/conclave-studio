//! Handing work to bots: the PO assigns a task, the bot's worktree is made, and the run's end
//! moves the card on. Every move is a logged handoff (BR-5) through [`crate::pipeline::advance`].

use crate::board;
use crate::inbox::find;
use crate::pipeline::log::HandoffLog;
use crate::pipeline::{Card, Handoff, Role, Step, advance, log};
use crate::team;
use crate::worktree::{self, Worktree};
use anyhow::{Context, Result};
use conclave::index::Index;
use std::path::Path;

/// `SPEC-0003 · T2` → (`SPEC-0003`, 2).
pub(crate) fn split_task(task: &str) -> Result<(&str, usize)> {
    let (spec, n) = task.split_once(" · T").with_context(|| format!("`{task}` is not a task id like `SPEC-0003 · T2`"))?;
    Ok((spec, n.parse().with_context(|| format!("`{task}` has no task number"))?))
}

/// Where a card is now: its last handoff, or a fresh task waiting for the PO.
fn current(handoffs: &[Handoff], task: &str) -> Result<Card> {
    if let Some(card) = log::cards(handoffs).into_iter().find(|c| c.artifact == task) {
        return Ok(card);
    }
    let (spec, n) = split_task(task)?;
    Ok(Card::task(spec, n))
}

/// What a coding bot is told: the task line and where to read the rest.
pub fn task_prompt(root: &Path, task: &str) -> Result<String> {
    let (spec_id, n) = split_task(task)?;
    let idx = Index::build(root)?;
    let spec = find(&idx, spec_id)?;
    let title = board::tasks(&spec.text).into_iter().find(|(i, _)| *i == n).map(|(_, t)| t).with_context(|| format!("{spec_id} has no task {n}"))?;
    Ok(format!("Implement task {n} of {spec_id} ({}): {title}\n\nRead {spec_id} and the ADRs it follows first. Work only in this worktree, commit on its branch, and run the task's verify command before you finish.", spec.path))
}

/// The PO assigns a task to a coding bot: worktree first, then the two handoffs
/// (assigned, started). Returns the worktree the run must use.
pub fn assign(root: &Path, task: &str, to: Role, at_ms: u64) -> Result<Worktree> {
    let log = HandoffLog::open(root)?;
    let card = current(&log.handoffs()?, task)?;
    let (assigned, to_bot) = advance(&card, &Step::Assigned { to }, 0, at_ms)?;
    let (_, started) = advance(&assigned, &Step::Started, 0, at_ms)?;
    let wt = worktree::ensure(root, to, task)?;
    log.append(&to_bot)?;
    log.append(&started)?;
    Ok(wt)
}

/// A coding run ended well: the task goes to QA for review.
pub fn finished(root: &Path, task: &str, at_ms: u64) -> Result<Handoff> {
    let log = HandoffLog::open(root)?;
    let card = current(&log.handoffs()?, task)?;
    let (_, handoff) = advance(&card, &Step::Finished, 0, at_ms).with_context(|| format!("{task} can't move on from {}", team::key(card.holder)))?;
    log.append(&handoff)?;
    Ok(handoff)
}
