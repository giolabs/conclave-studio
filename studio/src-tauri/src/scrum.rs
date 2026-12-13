//! Repos planned with the Scrum "Conclave" plugin, which keeps its artifacts in a visible
//! `conclave/` folder: ADRs in `conclave/product/adr/ADR-NNN-*.md` and stories in
//! `conclave/sprints/SPRINT-NNN/stories/<PREFIX>-NNN-*.md`, with `meta.md` per sprint.
//!
//! Studio reads them into board cards and never writes them: that plugin stays their owner.
//! Stories become tasks, the story's `discipline` becomes the task's area for routing
//! (ADR-0005), and a story waiting to start is implemented with the plugin's own
//! `/conclave-dev <ID>`.

use crate::board::BoardCard;
use anyhow::{Context, Result, bail};
use conclave::config::Config;
use conclave::import::{self, Converted};
use std::path::Path;
use std::process::Command;
use crate::pipeline::{Role, Stage};
use conclave::doc::Doc;
use conclave::lint;
use std::collections::{HashMap, HashSet};

const ADR_DIR: &str = "conclave/product/adr/";
const SPRINTS_DIR: &str = "conclave/sprints/";
/// The branch the import writes on, so the PO reviews it apart from their work.
pub const IMPORT_BRANCH: &str = "conclave-import-scrum";

/// What `conclave import scrum` did, or would do with `dry_run`.
#[derive(Debug, serde::Serialize)]
pub struct Imported {
    pub files: Vec<Converted>,
    pub written: usize,
    /// The branch it wrote on; `None` for a dry run or a folder without git.
    pub branch: Option<String>,
}

/// Convert the plugin's documents to conclave documents (`conclave import scrum`). A real run
/// first switches to a new branch; nothing is committed.
pub fn import(root: &Path, dry_run: bool) -> Result<Imported> {
    let files = import::plan(root, &Config::load(root)?)?;
    if dry_run {
        return Ok(Imported { files, written: 0, branch: None });
    }
    let branch = if root.join(".git").exists() { Some(switch_to_import_branch(root)?) } else { None };
    let written = import::write(root, &files, false)?;
    conclave::index::Index::build(root)?.save(root)?;
    Ok(Imported { files, written, branch })
}

fn switch_to_import_branch(root: &Path) -> Result<String> {
    let current = git(root, &["symbolic-ref", "--short", "HEAD"])?;
    if current.trim() != IMPORT_BRANCH {
        git(root, &["switch", "-c", IMPORT_BRANCH])?;
    }
    Ok(IMPORT_BRANCH.to_string())
}

fn git(root: &Path, args: &[&str]) -> Result<String> {
    let o = Command::new("git").args(args).current_dir(root).output().context("could not run git")?;
    if !o.status.success() {
        bail!("git {} failed: {}", args.join(" "), String::from_utf8_lossy(&o.stderr).trim());
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

/// The owner id the document screen shows for these files.
pub const OWNER: &str = "scrum";
/// The plugin's command that implements a story.
const DEV_COMMAND: &str = "/conclave-dev";

/// The sprint a file under `conclave/sprints/` belongs to: `SPRINT-000`.
fn sprint_of(path: &str) -> Option<&str> {
    path.strip_prefix(SPRINTS_DIR)?.split('/').next()
}

fn is_story(path: &str) -> bool {
    path.strip_prefix(SPRINTS_DIR).is_some_and(|rest| rest.split('/').nth(1) == Some("stories"))
}

/// The status steps of one of the plugin's documents, or `None` when the path is not its own.
/// Other files in `conclave/` (backlog, sprint meta) have no steps.
pub fn steps(path: &str) -> Option<&'static [&'static str]> {
    if path.starts_with(ADR_DIR) {
        Some(&["proposed", "accepted"])
    } else if is_story(path) {
        Some(&["ready", "in_progress", "review", "done"])
    } else {
        path.starts_with("conclave/").then_some(&[])
    }
}

/// A story's `discipline` as one of Studio's default areas, when there is an obvious one.
pub fn area_for(discipline: &str) -> String {
    let d = discipline.trim().to_ascii_lowercase();
    match d.as_str() {
        "backend" | "api" => "api",
        "frontend" | "web" | "mobile" => "web",
        "devops" | "infra" | "infrastructure" | "ops" => "infra",
        "data" | "database" | "db" => "db",
        "design" | "ux" | "ui" => "design",
        _ => return d,
    }
    .to_string()
}

/// The coding bot that owns an area by default, for a story already in progress.
fn coder_for(area: Option<&str>) -> Option<Role> {
    match area? {
        "api" | "db" | "infra" => Some(Role::Backend),
        "web" => Some(Role::Frontend),
        "design" => Some(Role::Designer),
        _ => None,
    }
}

/// Column and holder of a story from its status. `None` hides it.
fn story_place(status: &str, coder: Option<Role>) -> Option<(Stage, Role, Option<Role>)> {
    match status.trim().to_ascii_lowercase().replace('-', "_").as_str() {
        "draft" | "refined" | "ready" | "todo" | "backlog" | "planned" => Some((Stage::Tasks, Role::Po, None)),
        "in_progress" | "doing" | "wip" => Some((Stage::Code, coder.unwrap_or(Role::Po), coder)),
        "review" | "in_review" | "qa" => Some((Stage::Review, Role::Qa, coder)),
        "done" | "accepted" | "closed" => Some((Stage::Done, Role::Po, coder)),
        _ => None,
    }
}

fn title_of(d: &Doc, id: &str) -> String {
    let title = d.fm("title").or(d.title.as_deref()).unwrap_or_default();
    title.strip_prefix(id).map(|t| t.trim_start_matches(':').trim()).unwrap_or(title).to_string()
}

fn card(id: String, title: String, place: (Stage, Role, Option<Role>)) -> BoardCard {
    let (stage, holder, implementer) = place;
    BoardCard { needs_you: holder == Role::Po && stage != Stage::Done, id, title, stage, holder, implementer, status: None, grey_zones: 0, area: None, command: None }
}

fn story_card(d: &Doc) -> Option<BoardCard> {
    let id = d.id.clone()?;
    let area = d.fm("discipline").map(area_for);
    let place = story_place(d.fm("status")?, coder_for(area.as_deref()))?;
    let mut c = card(id.clone(), title_of(d, &id), place);
    c.command = (c.stage == Stage::Tasks).then(|| format!("{DEV_COMMAND} {id}"));
    c.area = area;
    Some(c)
}

fn adr_card(d: &Doc) -> Option<BoardCard> {
    let id = d.id.clone()?;
    let place = match d.fm("status")? {
        "proposed" | "draft" => (Stage::Adr, Role::TechLead, None),
        "accepted" => (Stage::Done, Role::Po, None),
        _ => return None,
    };
    let mut c = card(id.clone(), title_of(d, &id), place);
    c.status = d.fm("status").map(str::to_string);
    c.grey_zones = lint::check(d).blockers.len();
    Some(c)
}

/// The board cards of the plugin's ADRs and of the stories of every sprint that is not closed.
/// A file that `conclave import scrum` already converted shows as its conclave document only.
pub fn cards<'a>(docs: impl IntoIterator<Item = &'a Doc>) -> Vec<BoardCard> {
    let all: Vec<&Doc> = docs.into_iter().collect();
    let imported: HashSet<&str> = all.iter().filter_map(|d| d.fm("imported_from")).collect();
    let docs: Vec<&Doc> = all.into_iter().filter(|d| d.path.starts_with("conclave/") && !imported.contains(d.path.as_str())).collect();
    let sprint_status: HashMap<&str, &str> = docs.iter().filter(|d| d.path.ends_with("/meta.md")).filter_map(|d| Some((sprint_of(&d.path)?, d.fm("status")?))).collect();
    let open = |d: &Doc| sprint_of(&d.path).is_some_and(|s| sprint_status.get(s).is_none_or(|st| *st != "closed"));
    let stories = docs.iter().filter(|d| is_story(&d.path) && open(d)).filter_map(|d| story_card(d));
    let adrs = docs.iter().filter(|d| d.path.starts_with(ADR_DIR)).filter_map(|d| adr_card(d));
    stories.chain(adrs).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use conclave::doc::parse;

    fn story(sprint: &str, id: &str, status: &str, discipline: &str) -> Doc {
        parse(&format!("conclave/sprints/{sprint}/stories/{id}-x.md"), &format!("---\nid: \"{id}\"\ntitle: \"Story {id}\"\nstatus: {status}\ndiscipline: \"{discipline}\"\n---\n# {id}: Story {id}\n"))
    }

    fn meta(sprint: &str, status: &str) -> Doc {
        parse(&format!("conclave/sprints/{sprint}/meta.md"), &format!("---\nid: \"{sprint}\"\nstatus: {status}\n---\n# {sprint}\n"))
    }

    #[test]
    fn stories_become_tasks_with_their_area_and_the_plugins_command() {
        let docs = [meta("SPRINT-000", "active"), story("SPRINT-000", "FS-005", "ready", "devops"), story("SPRINT-000", "FS-006", "in_progress", "frontend"), story("SPRINT-000", "FS-007", "review", "backend")];
        let cards = cards(&docs);
        let at: Vec<_> = cards.iter().map(|c| (c.id.as_str(), c.stage, c.holder, c.area.as_deref(), c.needs_you)).collect();
        assert_eq!(at, [("FS-005", Stage::Tasks, Role::Po, Some("infra"), true), ("FS-006", Stage::Code, Role::Frontend, Some("web"), false), ("FS-007", Stage::Review, Role::Qa, Some("api"), false)]);
        assert_eq!(cards[0].command.as_deref(), Some("/conclave-dev FS-005"));
        assert_eq!(cards[0].title, "Story FS-005");
        assert_eq!(cards[1].command, None);
    }

    #[test]
    fn closed_sprints_and_other_folders_stay_off_the_board() {
        let docs = [meta("SPRINT-000", "closed"), story("SPRINT-000", "FS-001", "done", "devops"), story("SPRINT-001", "FS-010", "ready", "devops"), parse("conclave/product/backlog.md", "---\nid: \"BL\"\nstatus: active\n---\n")];
        assert_eq!(cards(&docs).iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["FS-010"]);
    }

    #[test]
    fn adrs_wait_in_the_adr_column_until_accepted() {
        let adr = |id: &str, status: &str| parse(&format!("conclave/product/adr/{id}-x.md"), &format!("---\nid: \"{id}\"\ntitle: \"Decision {id}\"\nstatus: {status}\n---\n# {id}: Decision {id}\n"));
        let cards = cards(&[adr("ADR-001", "proposed"), adr("ADR-002", "accepted"), adr("ADR-003", "superseded")]);
        let at: Vec<_> = cards.iter().map(|c| (c.id.as_str(), c.stage, c.holder, c.needs_you)).collect();
        assert_eq!(at, [("ADR-001", Stage::Adr, Role::TechLead, false), ("ADR-002", Stage::Done, Role::Po, false)]);
    }

    #[test]
    fn only_the_plugins_files_get_steps() {
        assert_eq!(steps("conclave/product/adr/ADR-001-x.md"), Some(&["proposed", "accepted"][..]));
        assert_eq!(steps("conclave/sprints/SPRINT-000/stories/FS-005-x.md").map(<[_]>::len), Some(4));
        assert_eq!(steps("conclave/product/backlog.md"), Some(&[][..]));
        assert_eq!(steps("notes/plan.md"), None);
    }

    #[test]
    fn imported_files_leave_the_board_to_their_conclave_documents() {
        let docs = [meta("SPRINT-000", "active"), story("SPRINT-000", "FS-005", "ready", "devops"), story("SPRINT-000", "FS-006", "ready", "devops"), parse("docs/specs/SPEC-0005-x.md", "---\nkind: spec\nid: SPEC-0005\nimported_from: conclave/sprints/SPRINT-000/stories/FS-005-x.md\n---\n")];
        assert_eq!(cards(&docs).iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["FS-006"]);
    }

    #[test]
    fn disciplines_map_to_default_areas() {
        assert_eq!(area_for("DevOps"), "infra");
        assert_eq!(area_for("mobile"), "web");
        assert_eq!(area_for("ml"), "ml");
    }
}
