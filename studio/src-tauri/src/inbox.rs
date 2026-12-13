//! The Decision inbox: what waits for the PO, and the PO's three answers: choose an option in a
//! grey zone, accept, or request changes (SPEC-0004). Only Studio's UI calls these, after a
//! click; `accept` also needs the native confirmation the app shows first (R-0003-5).

use crate::board::{self, BoardCard};
use crate::impact::{self, Impact};
use crate::pipeline::log::{Decision, HandoffLog};
use crate::pipeline::{Card, Handoff, Role, Stage, Step, advance};
use anyhow::{Context, Result, bail};
use conclave::doc::{Doc, Kind};
use conclave::grey::{self, Question};
use conclave::index::Index;
use conclave::{lint, workflow};
use serde::Serialize;
use std::path::Path;

/// How `lint` names a grey zone that is an open question; the inbox lists those as questions.
const OPEN_QUESTION: &str = "open question:";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InboxItem {
    pub card: BoardCard,
    /// The bot that wrote the document or did the work.
    pub author: Role,
    pub questions: Vec<Question>,
    /// Lint errors that also block accepting.
    pub errors: Vec<String>,
    /// The ADR's Verify commands, for `conclave check <ID>`.
    pub verify: Vec<String>,
    pub since_ms: Option<u64>,
    /// What accepting changes ("If you accept").
    pub impact: Vec<Impact>,
    /// (sections without grey zones, sections), for the "ready to accept" bar.
    pub sections: (usize, usize),
    /// Grey zones that are not open questions: an assumption marked `[?]`, an empty
    /// `applies_to`. They are fixed in the document or by the bot, not answered here.
    pub other: Vec<String>,
}

/// Cards held by the PO, and documents with grey zones that no handoff ever moved (written by
/// hand or converted from another tool: only the PO answers them), oldest handoff first,
/// each with its open questions. A document a bot is reworking waits for its handoff back.
pub fn inbox(root: &Path) -> Result<Vec<InboxItem>> {
    let idx = Index::build(root)?;
    let handoffs = HandoffLog::open(root)?.handoffs()?;
    let layout = board::layout(idx.docs.values(), &handoffs);
    let untouched = |c: &BoardCard| !handoffs.iter().any(|h| h.artifact == c.id);
    let waits = |c: &BoardCard| c.needs_you || (c.grey_zones > 0 && c.stage != Stage::Done && untouched(c));
    let mut items: Vec<InboxItem> = layout.cards.into_iter().filter(waits).map(|card| item(root, &idx, &handoffs, card)).collect::<Result<_>>()?;
    items.sort_by_key(|i| i.since_ms.unwrap_or(0));
    Ok(items)
}

fn item(root: &Path, idx: &Index, handoffs: &[Handoff], card: BoardCard) -> Result<InboxItem> {
    let last = handoffs.iter().rev().find(|h| h.artifact == card.id && h.to == Role::Po);
    let author = card.implementer.or(last.map(|h| h.from)).unwrap_or(Role::TechLead);
    // Tasks waiting for review have no document of their own.
    let Some(d) = lookup(idx, &card.id) else {
        return Ok(InboxItem { since_ms: last.map(|h| h.at_ms), author, questions: vec![], errors: vec![], verify: vec![], impact: vec![], sections: (0, 0), other: vec![], card });
    };
    let raw = read(root, d)?;
    let report = lint::check(d);
    Ok(InboxItem {
        since_ms: last.map(|h| h.at_ms),
        author,
        questions: grey::questions(&raw),
        other: report.blockers.into_iter().filter(|b| !b.starts_with(OPEN_QUESTION)).collect(),
        errors: report.errors,
        verify: d.verify.clone(),
        impact: impact::of(idx, d),
        sections: grey::section_stats(&raw),
        card,
    })
}

/// Answer a grey zone: the question line becomes `- [x] ... → b) ...` in the file (BR-3), and the
/// choice and note go to the log for the bot's next turn.
pub fn answer(root: &Path, id: &str, line: usize, key: char, note: Option<&str>, at_ms: u64) -> Result<()> {
    let idx = Index::build(root)?;
    let d = find(&idx, id)?;
    let path = root.join(&d.path);
    let raw = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", d.path))?;
    let q = grey::questions(&raw).into_iter().find(|q| q.line == line).with_context(|| format!("{id} line {line} is not an open question any more"))?;
    let new = grey::choose(&raw, line, key)?;
    std::fs::write(&path, new).with_context(|| format!("cannot write {}", d.path))?;
    let option = q.options.iter().find(|o| o.key == key).map(|o| format!("{key}) {}", o.text)).unwrap_or_default();
    let note = note.map(str::trim).filter(|n| !n.is_empty()).map(str::to_string);
    HandoffLog::open(root)?.append_decision(&Decision { artifact: id.to_string(), question: q.text, option, note, at_ms })
}

/// Answer a grey zone that came without options in the PO's own words: `- [x] Q → words`.
pub fn answer_in_words(root: &Path, id: &str, line: usize, words: &str, at_ms: u64) -> Result<()> {
    let idx = Index::build(root)?;
    let d = find(&idx, id)?;
    let path = root.join(&d.path);
    let raw = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", d.path))?;
    let q = grey::questions(&raw).into_iter().find(|q| q.line == line).with_context(|| format!("{id} line {line} is not an open question any more"))?;
    std::fs::write(&path, grey::answer_in_words(&raw, line, words)?).with_context(|| format!("cannot write {}", d.path))?;
    HandoffLog::open(root)?.append_decision(&Decision { artifact: id.to_string(), question: q.text, option: words.trim().to_string(), note: None, at_ms })
}

/// Accept an ADR or idea, or mark a spec ready, then hand the card on. The caller has already
/// shown the PO the native confirmation. Refuses documents with grey zones or lint errors.
pub fn accept(root: &Path, id: &str, at_ms: u64) -> Result<&'static str> {
    let idx = Index::build(root)?;
    let d = find(&idx, id)?;
    let kind = d.kind.context("the document has no kind")?;
    let (from, _) = workflow::transition(kind);
    if d.status.as_deref() != Some(from) {
        bail!("{id} is `{}`; only a `{from}` document can be accepted", d.status.as_deref().unwrap_or("?"));
    }
    let report = lint::check(d);
    if !report.errors.is_empty() || !report.blockers.is_empty() {
        bail!("{id} has {} error(s) and {} grey zone(s): resolve them first", report.errors.len(), report.blockers.len());
    }
    let to = workflow::promote(root, d)?;
    if let Some(stage) = review_stage(kind) {
        let card = Card { artifact: id.to_string(), stage, holder: Role::Po, implementer: None };
        let (_, handoff) = advance(&card, &Step::Accepted, 0, at_ms).map_err(anyhow::Error::from)?;
        HandoffLog::open(root)?.append(&handoff)?;
    }
    Ok(to)
}

/// Send the card back to whoever worked on it, with the PO's note.
pub fn request_changes(root: &Path, id: &str, note: &str, at_ms: u64) -> Result<Handoff> {
    if note.trim().is_empty() {
        bail!("say what to change: the note goes to the bot");
    }
    let snapshot = board::snapshot(root)?;
    let c = snapshot.cards.iter().find(|c| c.id == id).with_context(|| format!("{id} is not on the board"))?;
    let card = Card { artifact: c.id.clone(), stage: c.stage, holder: c.holder, implementer: c.implementer };
    let (_, handoff) = advance(&card, &Step::ChangesRequested { note: note.trim().to_string() }, 0, at_ms).map_err(anyhow::Error::from)?;
    HandoffLog::open(root)?.append(&handoff)?;
    Ok(handoff)
}

/// The pipeline stage where the PO reviews this kind of document. Ideas have none.
fn review_stage(kind: Kind) -> Option<Stage> {
    match kind {
        Kind::Adr => Some(Stage::Adr),
        Kind::Spec => Some(Stage::Spec),
        Kind::Idea | Kind::Sprint => None,
    }
}

fn lookup<'a>(idx: &'a Index, id: &str) -> Option<&'a Doc> {
    idx.by_id(id)
}

pub fn find<'a>(idx: &'a Index, id: &str) -> Result<&'a Doc> {
    lookup(idx, id).with_context(|| format!("cannot find {id} in the repo"))
}

fn read(root: &Path, d: &Doc) -> Result<String> {
    std::fs::read_to_string(root.join(&d.path)).with_context(|| format!("cannot read {}", d.path))
}
