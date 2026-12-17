//! The Decision inbox: what waits for the PO, and the PO's three answers: choose an option in a
//! grey zone, accept, or request changes (SPEC-0004). Only Studio's UI calls these, after a
//! click; `accept` also needs the native confirmation the app shows first (R-0003-5).

use crate::board::{self, BoardCard};
use crate::impact::{self, Impact};
use crate::pipeline::log::{Decision, HandoffLog};
use crate::pipeline::{Card, Handoff, Role, Stage, Step, advance};
use anyhow::{Context, Result, bail};
use conclave::doc::{Doc, Kind, set_frontmatter};
use conclave::grey::{self, Question};
use conclave::index::Index;
use conclave::{lint, workflow};
use serde::Serialize;
use std::path::Path;

/// The frontmatter key whose emptiness `lint` reports as a grey zone.
const EMPTY_SCOPE: &str = "applies_to";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InboxItem {
    pub card: BoardCard,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task: Option<TaskContext>,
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
    /// Grey zones that are not open questions: assumptions marked `[?]` and an empty
    /// `applies_to`. The PO rewrites them here, or asks the bot to.
    pub unresolved: Vec<Unresolved>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review: Option<crate::grey_review::Review>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TaskContext {
    pub spec_id: String,
    pub spec_title: Option<String>,
    pub verify: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proposal: Option<crate::assignment::Proposal>,
}

/// A grey zone the PO resolves by writing what the document should say.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Unresolved {
    /// 1-based line in the file; 0 for a frontmatter key that is not there yet.
    pub line: usize,
    /// The frontmatter key it is about (`applies_to`), or `None` for a line of the body.
    pub field: Option<String>,
    /// What it says now, without its `[?]` markers, for the PO to edit.
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
}

/// Cards that need the PO (see `board`: held by the PO, or with grey zones no handoff ever
/// moved), oldest handoff first, each with its open questions.
pub fn inbox(root: &Path) -> Result<Vec<InboxItem>> {
    let idx = Index::build(root)?;
    let handoffs = HandoffLog::open(root)?.handoffs()?;
    let layout = board::layout(idx.docs.values(), &handoffs);
    let mut items = Vec::new();
    for card in layout.cards {
        let review = if matches!(card.stage, Stage::Adr | Stage::Spec | Stage::Idea) {
            match crate::grey_review::load(root, &card.id) {
                Ok(review) => review,
                Err(error) => {
                    crate::logs::warn("inbox", &format!("could not read review for {}: {error:#}", card.id));
                    None
                }
            }
        } else {
            None
        };
        // The last placeholder can be removed while the bot is still writing. Keep its review
        // visible until the run returns the draft to the PO.
        let under_review = matches!(card.status.as_deref(), Some("draft" | "proposed"))
            && review.as_ref().is_some_and(|r| {
                (r.outcome == crate::grey_review::Outcome::Running || !r.patch.is_empty())
                    && !handoffs.iter().any(|h| h.artifact == card.id && h.at_ms >= r.started_at)
            });
        if card.needs_you || under_review {
            items.push(item(root, &idx, &handoffs, card, review)?);
        }
    }
    items.sort_by_key(|i| i.since_ms.unwrap_or(0));
    Ok(items)
}

fn item(root: &Path, idx: &Index, handoffs: &[Handoff], card: BoardCard, review: Option<crate::grey_review::Review>) -> Result<InboxItem> {
    let last = handoffs.iter().rev().find(|h| h.artifact == card.id && h.to == Role::Po);
    let author = card.implementer.or(last.map(|h| h.from)).unwrap_or(Role::TechLead);
    // Tasks waiting for review have no document of their own.
    let Some(d) = lookup(idx, &card.id) else {
        let task = crate::dispatch::split_task(&card.id).ok().and_then(|(spec_id, number)| {
            let spec = lookup(idx, spec_id)?;
            let (_, _, verify) = conclave::architecture::tasks_with_verification(&spec.text)
                .into_iter().find(|(n, _, _)| *n == number)?;
            Some(TaskContext { spec_id: spec_id.to_owned(), spec_title: spec.title.clone(), verify, proposal: None })
        });
        return Ok(InboxItem { task, since_ms: last.map(|h| h.at_ms), author, questions: vec![], errors: vec![], verify: vec![], impact: vec![], sections: (0, 0), unresolved: vec![], review: None, card });
    };
    let raw = read(root, d)?;
    let report = lint::check(d);
    Ok(InboxItem {
        task: None,
        since_ms: last.map(|h| h.at_ms),
        author,
        questions: grey::questions(&raw),
        unresolved: unresolved(&raw, d, &report.blockers),
        review,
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

/// The `[?]` assumptions of `d` and, when its blockers say so, its empty `applies_to`.
fn unresolved(raw: &str, d: &Doc, blockers: &[String]) -> Vec<Unresolved> {
    let lines: Vec<&str> = raw.split('\n').collect();
    let headings: Vec<_> = lines.iter().enumerate().filter_map(|(i, line)| {
        let heading = line.trim().trim_start_matches('#');
        (heading != line.trim() && heading.starts_with(' ')).then_some((i + 1, heading.trim()))
    }).collect();
    let mut out: Vec<Unresolved> = d
        .assumptions
        .iter()
        .filter_map(|a| match a.strip_prefix('L').and_then(|r| r.split_once(": ")).and_then(|(n, _)| n.parse::<usize>().ok()) {
            Some(n) => Some(Unresolved { line: n, field: None, text: grey::assumption_parts(lines.get(n - 1)?.trim_end_matches('\r')).1, section: headings.iter().rev().find(|(line, _)| *line < n).map(|(_, title)| title.to_string()) }),
            None => {
                let (key, value) = a.split_once(": ")?;
                Some(Unresolved { line: grey::frontmatter_line(raw, key).unwrap_or(0), field: Some(key.to_string()), text: grey::assumption_parts(value).1, section: None })
            }
        })
        .collect();
    if blockers.iter().any(|b| b.contains(EMPTY_SCOPE)) {
        out.push(Unresolved { line: grey::frontmatter_line(raw, EMPTY_SCOPE).unwrap_or(0), field: Some(EMPTY_SCOPE.to_string()), text: String::new(), section: None });
    }
    out
}

/// Resolve an assumption or the empty `applies_to` with what the PO wrote. For `applies_to`
/// the text is a comma-separated list of globs.
pub fn resolve(root: &Path, id: &str, line: usize, field: Option<&str>, text: &str, at_ms: u64) -> Result<()> {
    let idx = Index::build(root)?;
    let d = find(&idx, id)?;
    let path = root.join(&d.path);
    let raw = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", d.path))?;
    let text = text.trim();
    if text.is_empty() || text.contains("[?]") {
        bail!("write what it should say, without `[?]`");
    }
    let new = match field {
        None => grey::rewrite_assumption(&raw, line, text)?,
        Some(EMPTY_SCOPE) => {
            let globs: Vec<&str> = text.split(',').map(str::trim).filter(|g| !g.is_empty()).collect();
            set_frontmatter(&raw, EMPTY_SCOPE, &serde_json::to_string(&globs).context("cannot write the globs")?)
        }
        Some(key) => set_frontmatter(&raw, key, &serde_json::to_string(text).context("cannot write the value")?),
    };
    std::fs::write(&path, new).with_context(|| format!("cannot write {}", d.path))?;
    let question = field.map_or_else(|| format!("line {line}"), str::to_string);
    HandoffLog::open(root)?.append_decision(&Decision { artifact: id.to_string(), question, option: text.to_string(), note: None, at_ms })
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
    // Imported or manually written drafts can require a PO decision before their first handoff.
    // The request still originates from the PO and keeps the existing review transition.
    let holder = if c.needs_you && c.holder == Role::TechLead && matches!(c.stage, Stage::Adr | Stage::Spec) {
        Role::Po
    } else {
        c.holder
    };
    let card = Card { artifact: c.id.clone(), stage: c.stage, holder, implementer: c.implementer };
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
