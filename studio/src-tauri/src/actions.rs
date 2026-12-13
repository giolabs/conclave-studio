//! The repo data that routing reads and writes (ADR-0005): the areas in `.conclave/config.toml`,
//! the command manifest `.conclave/actions.toml`, the PO's saved rules `.conclave/routing.toml`,
//! and the dispatch log `.conclave/studio/routes.jsonl`. The first three are meant to be
//! committed; the log is Studio's own state (R-0003-6).

use crate::board::{Board, BoardCard};
use crate::pipeline::log::studio_dir;
use crate::pipeline::{Role, Stage};
use crate::route::{self, Action, ActionKind, Profile, Route, Rule, Runner, SavedRule};
use crate::team;
use anyhow::{Context, Result, bail};
use serde::{Deserialize, Serialize};
use conclave::index::Index;
use std::collections::{BTreeMap, HashMap};
use std::io::Write;
use std::path::{Path, PathBuf};

/// Areas a repo has when its config doesn't list any.
pub const DEFAULT_AREAS: [&str; 5] = ["api", "web", "db", "design", "infra"];
pub const MANIFEST_FILE: &str = ".conclave/actions.toml";
pub const RULES_FILE: &str = ".conclave/routing.toml";
const LOG_FILE: &str = "routes.jsonl";

fn read_optional(path: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("read {}", path.display())),
    }
}

#[derive(Deserialize)]
struct AreasOnly {
    areas: Option<Vec<String>>,
}

/// The repo's areas: `areas = [...]` in `.conclave/config.toml`, or [`DEFAULT_AREAS`].
pub fn areas(root: &Path) -> Result<Vec<String>> {
    let path = root.join(conclave::config::CONFIG_FILE);
    let listed = match read_optional(&path)? {
        Some(text) => toml::from_str::<AreasOnly>(&text).with_context(|| format!("parse {}", path.display()))?.areas,
        None => None,
    };
    Ok(listed.unwrap_or_else(|| DEFAULT_AREAS.iter().map(|a| a.to_string()).collect()))
}

/// One command a repo declares: `[commands."/conclave-dev"] action = "implement"`, `artifact = "$1"`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct CommandEntry {
    pub action: String,
    #[serde(default)]
    pub artifact: Option<String>,
    #[serde(default)]
    pub area: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct Manifest {
    #[serde(default)]
    pub commands: BTreeMap<String, CommandEntry>,
}

impl Manifest {
    pub fn load(root: &Path) -> Result<Manifest> {
        let path = root.join(MANIFEST_FILE);
        let Some(text) = read_optional(&path)? else { return Ok(Manifest::default()) };
        let manifest: Manifest = toml::from_str(&text).with_context(|| format!("parse {}", path.display()))?;
        for (command, entry) in &manifest.commands {
            if ActionKind::parse(&entry.action).is_none() {
                bail!("{}: `{command}` maps to `{}`, which is not an action kind", path.display(), entry.action);
            }
        }
        Ok(manifest)
    }

    /// The action a suggested command stands for (R-0005-4). The longest declared prefix wins;
    /// `$1`, `$2`… are the words after it. Anything undeclared is `unknown`, and
    /// `conclave accept` is always the PO's, whatever the manifest says.
    pub fn action_for(&self, command: &str, from: Option<Role>) -> Action {
        let words: Vec<&str> = command.split_whitespace().collect();
        let mut action = Action { command: Some(command.trim().to_string()), from, ..Action::new(ActionKind::Unknown) };
        if words.starts_with(&["conclave", "accept"]) {
            action.kind = ActionKind::Accept;
            action.artifact = words.get(2).map(|w| w.to_string());
            return action;
        }
        let hit = self.commands.iter().filter(|(key, _)| words.starts_with(&key.split_whitespace().collect::<Vec<_>>())).max_by_key(|(key, _)| key.split_whitespace().count());
        if let Some((key, entry)) = hit {
            let args = &words[key.split_whitespace().count()..];
            action.kind = ActionKind::parse(&entry.action).unwrap_or(ActionKind::Unknown);
            action.artifact = entry.artifact.as_deref().and_then(|a| fill(a, args));
            action.area = entry.area.as_deref().and_then(|a| fill(a, args));
        }
        action
    }
}

/// `$2` → the second word after the command; anything else is taken as written.
fn fill(template: &str, args: &[&str]) -> Option<String> {
    match template.strip_prefix('$').and_then(|n| n.parse::<usize>().ok()) {
        Some(n) => args.get(n.checked_sub(1)?).map(|a| a.trim_matches(|c: char| c == '`' || c == ',').to_string()),
        None => Some(template.to_string()),
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct RulesFile {
    #[serde(default, rename = "rule")]
    rules: Vec<SavedRule>,
}

/// The PO's saved routing rules.
pub fn rules(root: &Path) -> Result<Vec<SavedRule>> {
    let path = root.join(RULES_FILE);
    let Some(text) = read_optional(&path)? else { return Ok(vec![]) };
    Ok(toml::from_str::<RulesFile>(&text).with_context(|| format!("parse {}", path.display()))?.rules)
}

/// Save a rule, replacing the one for the same kind and area.
pub fn remember(root: &Path, rule: SavedRule) -> Result<()> {
    if rule.action.po_only() || rule.action == ActionKind::Unknown {
        bail!("Studio can't remember a bot for `{}`", rule.action);
    }
    let mut file = RulesFile { rules: rules(root)? };
    file.rules.retain(|r| !(r.action == rule.action && r.area == rule.area));
    file.rules.push(rule);
    let path = root.join(RULES_FILE);
    let body = format!("# Routing rules the PO saved in Conclave Studio (ADR-0005). Commit this file.\n{}", toml::to_string_pretty(&file).context("serialize the rules")?);
    std::fs::write(&path, body).with_context(|| format!("write {}", path.display()))
}

/// Everything routing needs about the repo, read once per request.
pub struct Routing {
    pub team: Vec<Profile>,
    pub rules: Vec<SavedRule>,
    pub manifest: Manifest,
    pub cards: Vec<BoardCard>,
    /// Ids a conversion replaced, to the conclave id that took their place: `ADR-001` → `ADR-0001`.
    pub renamed: HashMap<String, String>,
}

impl Routing {
    pub fn load(root: &Path, board: Board) -> Result<Routing> {
        let areas = areas(root)?;
        let team = team::load_all(root)?.iter().map(|d| team::profile(d, &areas)).collect::<Result<Vec<_>>>()?;
        Ok(Routing { team, rules: rules(root)?, manifest: Manifest::load(root)?, cards: board.cards, renamed: renamed(&Index::build(root)?) })
    }

    /// The action with the id a bot used before a conversion replaced by the current one.
    fn current(&self, action: Action) -> Action {
        match action.artifact.as_deref().and_then(|id| self.renamed.get(&id.to_ascii_uppercase())) {
            Some(id) => Action { artifact: Some(id.clone()), ..action },
            None => action,
        }
    }

    fn card(&self, action: &Action) -> Option<&BoardCard> {
        let id = action.artifact.as_deref()?;
        self.cards.iter().find(|c| c.id == id)
    }

    pub fn route(&self, action: &Action) -> Route {
        route::route(action, self.card(action), &self.team, &self.rules)
    }
}

/// A next step a bot proposed: a typed action through the `next` tool, or a command from its reply.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Proposal {
    pub from: Role,
    #[serde(default)]
    pub action: Option<Action>,
    #[serde(default)]
    pub command: Option<String>,
}

/// An action with the route Studio would take for it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Planned {
    pub action: Action,
    pub route: Route,
}

/// The next actions: the bots' proposals, then the tasks that wait for the PO to hand them out.
/// A proposal that names a waiting task (`/conclave-dev FS-005`) is folded into that task, so
/// it shows once and routes with the task's area.
pub fn plan(routing: &Routing, proposals: &[Proposal]) -> Vec<Planned> {
    let proposed: Vec<Action> = proposals
        .iter()
        .filter_map(|p| match (&p.action, &p.command) {
            (Some(a), _) => Some(Action { from: Some(p.from), ..a.clone() }),
            (None, Some(c)) => Some(routing.manifest.action_for(c, Some(p.from))),
            (None, None) => None,
        })
        .map(|a| routing.current(a))
        .collect();
    let mut waiting: Vec<Action> = routing.cards.iter().filter(|c| c.stage == Stage::Tasks && c.holder == Role::Po).map(|c| waiting_task(c, &proposed)).collect();
    // Tasks a bot proposed come first, in the order it proposed them.
    waiting.sort_by_key(|w| proposed.iter().position(|p| names_task(p, w)).unwrap_or(usize::MAX));
    let folded = |a: &Action| waiting.iter().any(|w| names_task(a, w));
    let kept = proposed.iter().filter(|a| !folded(a)).cloned();
    kept.chain(waiting.iter().cloned()).map(|action| Planned { route: routing.route(&action), action }).collect()
}

/// Implementing a task card: its id, area and, for a plugin's story, the command that starts it.
pub fn task_action(card: &BoardCard) -> Action {
    Action { artifact: Some(card.id.clone()), area: card.area.clone(), command: card.command.clone(), ..Action::new(ActionKind::Implement) }
}

/// Whether a proposal is about the waiting task `task`: the same command, or `implement` on it.
fn names_task(proposal: &Action, task: &Action) -> bool {
    let same_command = proposal.command.is_some() && proposal.command == task.command;
    let same_work = proposal.kind.writes_code() && proposal.artifact == task.artifact;
    same_command || same_work
}

/// A task waiting for the PO as an `implement` action, credited to the bot that proposed it.
fn waiting_task(card: &BoardCard, proposed: &[Action]) -> Action {
    let task = task_action(card);
    match proposed.iter().find(|p| names_task(p, &task)) {
        Some(p) => Action { from: p.from, why: p.why.clone(), ..task },
        None => task,
    }
}

/// One dispatched action, as `.conclave/studio/routes.jsonl` keeps it (R-0005-5).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Dispatched {
    pub at_ms: u64,
    pub action: Action,
    pub bot: Role,
    pub worktree: Option<String>,
    pub rule: Rule,
    pub reason: String,
    /// The PO ran it with another bot than the route named.
    #[serde(rename = "override")]
    pub overridden: bool,
}

pub fn log_path(root: &Path) -> Result<PathBuf> {
    Ok(studio_dir(root)?.join(LOG_FILE))
}

pub fn log(root: &Path, entry: &Dispatched) -> Result<()> {
    let path = log_path(root)?;
    let line = serde_json::to_string(entry).context("serialize the route")?;
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path).with_context(|| format!("open {}", path.display()))?;
    writeln!(f, "{line}").with_context(|| format!("append to {}", path.display()))
}

/// What the bot is told: the command it was suggested, or the action in words.
pub fn prompt(action: &Action) -> String {
    if let Some(command) = &action.command {
        return command.clone();
    }
    let on = action.artifact.as_deref().map_or(String::new(), |a| format!(" for {a}"));
    let what = match action.kind {
        ActionKind::CaptureIdea => "Write the idea document",
        ActionKind::PlanSprint => "Plan the next sprint",
        ActionKind::CloseSprint => "Close the sprint",
        ActionKind::WriteAdr => "Write the ADR",
        ActionKind::ReviseAdr => "Revise the ADR",
        ActionKind::WriteSpec => "Write the spec",
        ActionKind::SplitTasks => "Split the spec into tasks",
        ActionKind::Implement => "Implement the task",
        ActionKind::Design => "Do the design work",
        ActionKind::Review => "Review the work",
        ActionKind::Verify => "Run the checks",
        _ => "Do the next step",
    };
    let why = action.why.as_deref().map_or(String::new(), |w| format!("\n\nWhy: {w}"));
    format!("{what}{on}.{why}")
}

/// The run a dispatch starts: the bot, where, and whether it is a conclave task to hand off.
#[derive(Debug, Clone, PartialEq)]
pub struct Decided {
    pub entry: Dispatched,
    /// A conclave task (`SPEC-0003 · T2`) waiting for the PO: it goes through `dispatch::assign`.
    pub task: Option<String>,
}

/// Route the action, apply the PO's pick and say what runs. Saves the pick when `save_pick`.
pub fn decide(root: &Path, routing: &Routing, action: &Action, pick: Option<Role>, save_pick: bool, at_ms: u64) -> Result<Decided> {
    let route = routing.route(action);
    let (runner, overridden) = route::resolve(&route, action, pick)?;
    let Runner::Bot { role, worktree } = runner else { bail!("{} has no bot to run it", action.kind) };
    let card = routing.card(action);
    if save_pick {
        let area = action.area.clone().or_else(|| card.and_then(|c| c.area.clone()));
        remember(root, SavedRule { action: action.kind, area, bot: role })?;
    }
    // Only conclave's own tasks (`SPEC-0003 · T2`) have handoffs; a plugin's story runs its command.
    let task = card.filter(|c| action.kind.writes_code() && c.stage == Stage::Tasks && c.holder == Role::Po && c.id.contains(" · T")).map(|c| c.id.clone());
    let entry = Dispatched { at_ms, action: action.clone(), bot: role, worktree, rule: route.rule, reason: route.reason, overridden };
    Ok(Decided { entry, task })
}

/// Each id that only a file outside conclave still carries (`ADR-001` in the Scrum plugin's
/// folder) and the conclave document a conversion made of it.
fn renamed(idx: &Index) -> HashMap<String, String> {
    idx.docs
        .values()
        .filter(|d| d.kind.is_none())
        .filter_map(|d| {
            let old = d.id.as_deref()?;
            let new = idx.by_id(old).filter(|n| n.kind.is_some())?.id.clone()?;
            (!new.eq_ignore_ascii_case(old)).then(|| (old.to_ascii_uppercase(), new))
        })
        .collect()
}

#[cfg(test)]
#[path = "actions_tests.rs"]
mod tests;

