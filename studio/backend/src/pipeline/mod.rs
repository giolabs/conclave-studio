//! The fixed pipeline (SPEC-0004): idea → (PM) → ADR → (TL, PO accepts) → spec →
//! (TL, PO marks ready) → tasks → (BE/FE/DS) → code and PR → (QA) → review → (PO) → done.
//!
//! [`advance`] is the only way a card changes stage or holder, and every change is a
//! [`Handoff`] (BR-5). Pure functions: the caller reads grey zones from the document and
//! appends the handoff to the log ([`log`]).

pub mod log;

use serde::{Deserialize, Serialize};
use std::fmt;

/// Who holds a card: the human PO or one of the bots.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Po,
    Pm,
    TechLead,
    Backend,
    Frontend,
    Designer,
    Qa,
}

impl Role {
    /// Bots that take a task and write code in their own worktree (BR-4).
    pub fn implements_tasks(self) -> bool {
        matches!(self, Role::Backend | Role::Frontend | Role::Designer)
    }
}

/// Board columns, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Idea,
    Adr,
    Spec,
    Tasks,
    Code,
    Review,
    Done,
}

/// What moves a card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Step {
    /// The holder finished its part (a bot turn ended with the work done).
    Finished,
    /// The PO accepts an ADR, marks a spec ready or approves a review (BR-1).
    Accepted,
    /// The PO, or QA in review, sends the card back with a note.
    ChangesRequested { note: String },
    /// The PO hands a task to an implementing bot.
    Assigned { to: Role },
    /// The implementing bot started working on its task.
    Started,
    Interrupted,
}

/// One card on the board: an idea, ADR, spec or task (`SPEC-0003 · T2`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Card {
    pub artifact: String,
    pub stage: Stage,
    pub holder: Role,
    /// The bot that implements a task, kept while QA and the PO review it.
    pub implementer: Option<Role>,
}

/// A card changing hands (BR-5): who sends it, who receives it, the artifact and the state.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Handoff {
    pub from: Role,
    pub to: Role,
    pub artifact: String,
    pub stage: Stage,
    pub note: Option<String>,
    pub at_ms: u64,
}

/// Why a step was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refused {
    /// The document still has open questions or `[?]` assumptions (BR-3).
    GreyZones(usize),
    /// The step does not apply to the card where it is.
    NotAllowed { stage: Stage, holder: Role, step: String },
}

impl fmt::Display for Refused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Refused::GreyZones(n) => write!(f, "{n} grey zone(s) left: answer them before it moves forward"),
            Refused::NotAllowed { stage, holder, step } => write!(f, "`{step}` is not allowed in {stage:?} while {holder:?} holds it"),
        }
    }
}

impl std::error::Error for Refused {}

impl Card {
    /// A new idea, written by the PM bot from the PO's composer text.
    pub fn idea(artifact: &str) -> Self {
        Card { artifact: artifact.to_string(), stage: Stage::Idea, holder: Role::Pm, implementer: None }
    }

    /// A task from a ready spec's `## Tasks`, waiting for the PO to assign it.
    pub fn task(spec_id: &str, n: usize) -> Self {
        Card { artifact: format!("{spec_id} · T{n}"), stage: Stage::Tasks, holder: Role::Po, implementer: None }
    }
}

/// Apply one step. `grey_zones` is the count in the card's document; it blocks every step
/// that moves the card to a later stage. Returns the new card and the handoff to log.
pub fn advance(card: &Card, step: &Step, grey_zones: usize, at_ms: u64) -> Result<(Card, Handoff), Refused> {
    let (stage, to, implementer) = next(card, step)?;
    if stage_index(stage) > stage_index(card.stage) && grey_zones > 0 {
        return Err(Refused::GreyZones(grey_zones));
    }
    let note = match step {
        Step::ChangesRequested { note } => Some(note.clone()),
        _ => None,
    };
    let handoff = Handoff { from: card.holder, to, artifact: card.artifact.clone(), stage, note, at_ms };
    Ok((Card { artifact: card.artifact.clone(), stage, holder: to, implementer }, handoff))
}

/// The transition table: (new stage, new holder, implementer).
fn next(card: &Card, step: &Step) -> Result<(Stage, Role, Option<Role>), Refused> {
    use Role::*;
    use Stage::*;
    let imp = card.implementer;
    let back_to_implementer = || imp.map(|r| (Code, r, imp));
    let found = match (card.stage, card.holder, step) {
        (Idea, Pm, Step::Finished) => Some((Adr, TechLead, None)),
        (Adr, TechLead, Step::Finished) => Some((Adr, Po, None)),
        (Adr, Po, Step::Accepted) => Some((Spec, TechLead, None)),
        (Adr, Po, Step::ChangesRequested { .. }) => Some((Adr, TechLead, None)),
        (Spec, TechLead, Step::Finished) => Some((Spec, Po, None)),
        (Spec, Po, Step::Accepted) => Some((Done, Po, None)),
        (Spec, Po, Step::ChangesRequested { .. }) => Some((Spec, TechLead, None)),
        (Tasks, Po, Step::Assigned { to }) if to.implements_tasks() => Some((Tasks, *to, Some(*to))),
        (Tasks, holder, Step::Started) if Some(holder) == imp => Some((Code, holder, imp)),
        (Code, holder, Step::Interrupted) if Some(holder) == imp => Some((Tasks, holder, imp)),
        (Code, holder, Step::Finished) if Some(holder) == imp => Some((Review, Qa, imp)),
        (Review, Qa, Step::Finished) => Some((Review, Po, imp)),
        (Review, Qa, Step::ChangesRequested { .. }) | (Review, Po, Step::ChangesRequested { .. }) => back_to_implementer(),
        (Review, Po, Step::Accepted) => Some((Done, Po, imp)),
        _ => None,
    };
    found.ok_or_else(|| Refused::NotAllowed { stage: card.stage, holder: card.holder, step: step_name(step).to_string() })
}

fn stage_index(stage: Stage) -> usize {
    stage as usize
}

fn step_name(step: &Step) -> &'static str {
    match step {
        Step::Finished => "finished",
        Step::Accepted => "accepted",
        Step::ChangesRequested { .. } => "changes requested",
        Step::Assigned { .. } => "assigned",
        Step::Started => "started",
        Step::Interrupted => "interrupted",
    }
}

#[cfg(test)]
mod tests;
