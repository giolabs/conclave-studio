//! The Team board, computed from the repo's documents and the handoff log, never stored (BR-2).
//!
//! Documents set the column: an ADR is in `Adr` until it is accepted, a spec in `Spec` until it
//! is ready. The handoff log says who holds a card in that column, and moves tasks (the
//! `## Tasks` items of ready specs) through tasks, code, review and done.

use crate::pipeline::log::{HandoffLog, cards};
use crate::pipeline::{Card, Handoff, Role, Stage};
use crate::scrum;
use anyhow::Result;
use conclave::doc::{Doc, Kind};
use conclave::index::Index;
use conclave::lint;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BoardCard {
    pub id: String,
    pub title: String,
    pub stage: Stage,
    pub holder: Role,
    pub implementer: Option<Role>,
    /// The document's status; tasks have none.
    pub status: Option<String>,
    pub grey_zones: usize,
    /// The PO holds it: the card pulses and has an inbox item.
    pub needs_you: bool,
    /// The task's area, from an `[api]` tag at the start of its line (ADR-0005). Left out when
    /// there is none, so boards of repos without areas read as before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub area: Option<String>,
    /// The command that starts a task when the repo's own plugin owns it (`/conclave-dev FS-005`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Activity {
    pub handoff: Handoff,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Board {
    /// Whether the repo has a conclave config. Without one the UI offers to set it up.
    pub initialized: bool,
    pub cards: Vec<BoardCard>,
    /// Newest first.
    pub activity: Vec<Activity>,
}

/// Read the documents and the log under `root` and lay out the board.
pub fn snapshot(root: &Path) -> Result<Board> {
    let idx = Index::build(root)?;
    let handoffs = HandoffLog::open(root)?.handoffs()?;
    let initialized = root.join(conclave::config::CONFIG_FILE).is_file();
    Ok(Board { initialized, ..layout(idx.docs.values(), &handoffs) })
}

/// The board for these documents and handoffs. Pure, so tests need no repo.
pub fn layout<'a>(docs: impl IntoIterator<Item = &'a Doc>, handoffs: &[Handoff]) -> Board {
    let docs: Vec<&Doc> = docs.into_iter().collect();
    let logged: HashMap<String, Card> = cards(handoffs).into_iter().map(|c| (c.artifact.clone(), c)).collect();
    // Stories and ADRs of the Scrum plugin's `conclave/` folder, read only.
    let mut out = scrum::cards(docs.iter().copied());
    for d in docs {
        out.extend(doc_card(d, logged.get(d.id.as_deref().unwrap_or_default())));
        if d.kind == Some(Kind::Spec) && matches!(d.status.as_deref(), Some("ready" | "done")) {
            out.extend(task_cards(d, &logged));
        }
    }
    out.sort_by_key(|c| (c.stage, c.id.clone()));
    let titles: HashMap<&str, &str> = out.iter().map(|c| (c.id.as_str(), c.title.as_str())).collect();
    let activity = handoffs
        .iter()
        .rev()
        .map(|h| Activity { handoff: h.clone(), title: titles.get(h.artifact.as_str()).unwrap_or(&"").to_string() })
        .collect();
    Board { initialized: true, cards: out, activity }
}

/// Column and default holder from the document's kind and status. `None` hides the document.
fn placement(kind: Kind, status: &str) -> Option<(Stage, Role)> {
    match (kind, status) {
        (Kind::Idea, "draft" | "ready") => Some((Stage::Idea, Role::Pm)),
        (Kind::Adr, "proposed") => Some((Stage::Adr, Role::TechLead)),
        (Kind::Adr, "accepted") | (Kind::Spec, "ready" | "done") => Some((Stage::Done, Role::Po)),
        (Kind::Spec, "draft") => Some((Stage::Spec, Role::TechLead)),
        _ => None,
    }
}

fn doc_card(d: &Doc, logged: Option<&Card>) -> Option<BoardCard> {
    let (stage, default_holder) = placement(d.kind?, d.status.as_deref()?)?;
    let id = d.id.clone()?;
    // The log only says who holds the card inside the column the document puts it in.
    let holder = logged.filter(|c| c.stage == stage).map_or(default_holder, |c| c.holder);
    let title = d.title.as_deref().map(|t| strip_id(t, &id)).unwrap_or_default();
    let grey_zones = lint::check(d).blockers.len();
    // A document no handoff ever moved still needs the PO: while it has grey zones (only the PO
    // answers them), and when it came from another tool, until the PO accepts it.
    let unanswered = logged.is_none() && stage != Stage::Done && (grey_zones > 0 || d.fm("imported_from").is_some());
    Some(BoardCard { needs_you: needs_you(stage, holder) || unanswered, id, title, stage, holder, implementer: None, status: d.status.clone(), grey_zones, area: None, command: None })
}

fn task_cards(spec: &Doc, logged: &HashMap<String, Card>) -> Vec<BoardCard> {
    let spec_id = spec.id.as_deref().unwrap_or_default();
    tasks(&spec.text)
        .into_iter()
        .map(|(n, line)| {
            let fresh = Card::task(spec_id, n);
            let card = logged.get(&fresh.artifact).unwrap_or(&fresh);
            let (area, title) = task_area(&line);
            BoardCard {
                id: card.artifact.clone(),
                title: title.to_string(),
                area,
                command: None,
                stage: card.stage,
                holder: card.holder,
                implementer: card.implementer,
                status: None,
                grey_zones: 0,
                needs_you: needs_you(card.stage, card.holder),
            }
        })
        .collect()
}

fn needs_you(stage: Stage, holder: Role) -> bool {
    holder == Role::Po && stage != Stage::Done
}

/// The numbered items of a spec's `## Tasks`, without their `→ verify:` part.
pub fn tasks(body: &str) -> Vec<(usize, String)> {
    let mut in_tasks = false;
    let mut out = Vec::new();
    for line in body.lines() {
        if let Some(h) = line.strip_prefix("## ") {
            in_tasks = h.trim().eq_ignore_ascii_case("Tasks");
            continue;
        }
        let Some((num, rest)) = line.trim().split_once(". ") else { continue };
        if let (true, Ok(n)) = (in_tasks, num.parse::<usize>()) {
            let title = rest.split(" → verify").next().unwrap_or(rest).trim();
            out.push((n, title.to_string()));
        }
    }
    out
}

/// `[api] Webhook receiver` → (`api`, `Webhook receiver`). A task with no tag has no area.
pub fn task_area(title: &str) -> (Option<String>, &str) {
    let tagged = title.strip_prefix('[').and_then(|rest| rest.split_once(']'));
    match tagged {
        Some((area, rest)) if !area.is_empty() && area.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') => (Some(area.to_ascii_lowercase()), rest.trim()),
        _ => (None, title),
    }
}

fn strip_id(title: &str, id: &str) -> String {
    title.strip_prefix(id).map(|t| t.trim_start_matches(':').trim()).unwrap_or(title).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pipeline::{Step, advance};
    use conclave::doc::parse;

    fn doc(kind: &str, id: &str, status: &str, body: &str) -> Doc {
        parse(&format!("docs/{id}.md"), &format!("---\nkind: {kind}\nid: {id}\nstatus: {status}\n---\n# {id}: Title of {id}\n\n{body}"))
    }

    #[test]
    fn snapshot_says_whether_the_repo_has_a_config() {
        let root = std::env::temp_dir().join(format!("conclave-studio-board-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        assert!(!snapshot(&root).unwrap().initialized);
        conclave::config::Config::defaults("none", vec![]).install(&root).unwrap();
        assert!(snapshot(&root).unwrap().initialized);
        assert!(std::fs::read_to_string(root.join(".gitignore")).unwrap().contains(conclave::config::INDEX_FILE));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn board_places_documents_by_status() {
        let docs = [
            doc("idea", "IDEA-0001", "draft", "## Problem\n[?]\n"),
            doc("adr", "ADR-0005", "proposed", ""),
            doc("adr", "ADR-0004", "accepted", ""),
            doc("adr", "ADR-0001", "superseded", ""),
            doc("spec", "SPEC-0002", "draft", ""),
            doc("sprint", "SPRINT-0001", "active", ""),
        ];
        let board = layout(&docs, &[]);
        let at: Vec<_> = board.cards.iter().map(|c| (c.id.as_str(), c.stage, c.holder)).collect();
        assert_eq!(at, [("IDEA-0001", Stage::Idea, Role::Pm), ("ADR-0005", Stage::Adr, Role::TechLead), ("SPEC-0002", Stage::Spec, Role::TechLead), ("ADR-0004", Stage::Done, Role::Po)]);
        assert_eq!(board.cards[0].title, "Title of IDEA-0001");
        assert!(board.cards[0].grey_zones > 0);
    }

    #[test]
    fn board_takes_holders_and_task_stages_from_the_log() {
        let spec = doc("spec", "SPEC-0003", "ready", "## Tasks\n1. Webhook receiver → verify: `cargo test hook`\n2. Org switcher UI\n\n## Open questions\n- [x] Done\n");
        let adr = doc("adr", "ADR-0005", "proposed", "");
        let adr_card = Card { artifact: "ADR-0005".into(), stage: Stage::Adr, holder: Role::TechLead, implementer: None };
        let (_, to_po) = advance(&adr_card, &Step::Finished, 0, 1).unwrap();
        let (assigned, h1) = advance(&Card::task("SPEC-0003", 1), &Step::Assigned { to: Role::Backend }, 0, 2).unwrap();
        let (_, h2) = advance(&assigned, &Step::Started, 0, 3).unwrap();
        let board = layout([&spec, &adr], &[to_po, h1, h2]);
        let find = |id: &str| board.cards.iter().find(|c| c.id == id).unwrap();
        assert!(find("ADR-0005").needs_you);
        let t1 = find("SPEC-0003 · T1");
        assert_eq!((t1.title.as_str(), t1.stage, t1.implementer), ("Webhook receiver", Stage::Code, Some(Role::Backend)));
        let t2 = find("SPEC-0003 · T2");
        assert_eq!((t2.stage, t2.holder, t2.needs_you), (Stage::Tasks, Role::Po, true));
        assert_eq!(board.activity[0].handoff.at_ms, 3, "newest first");
        assert_eq!(board.activity[0].title, "Webhook receiver");
    }

    #[test]
    fn board_lets_the_document_win_over_the_log() {
        let accepted = doc("adr", "ADR-0006", "accepted", "");
        let stale = Handoff { from: Role::TechLead, to: Role::Po, artifact: "ADR-0006".into(), stage: Stage::Adr, note: None, at_ms: 1 };
        let board = layout([&accepted], &[stale]);
        assert_eq!((board.cards[0].stage, board.cards[0].needs_you), (Stage::Done, false));
    }

    #[test]
    fn board_reads_only_numbered_items_under_tasks() {
        let body = "## Scope\n1. Not a task\n## Tasks\n<!-- comment -->\n1. First → verify: `x`\n2. Second\n- bullet\n## Open questions\n3. Not a task\n";
        assert_eq!(tasks(body), [(1, "First".to_string()), (2, "Second".to_string())]);
    }

    #[test]
    fn board_reads_a_task_area_tag() {
        assert_eq!(task_area("[API] Webhook receiver"), (Some("api".to_string()), "Webhook receiver"));
        assert_eq!(task_area("[?] not an area"), (None, "[?] not an area"));
        assert_eq!(task_area("Plain task"), (None, "Plain task"));
        let spec = doc("spec", "SPEC-0009", "ready", "## Tasks\n1. [web] Org switcher\n");
        let card = &layout([&spec], &[]).cards[0];
        assert_eq!((card.title.as_str(), card.area.as_deref()), ("Org switcher", Some("web")));
    }
}
