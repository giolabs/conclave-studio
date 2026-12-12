//! Who runs a next action (ADR-0005). Every next step is an [`Action`] from a closed catalog,
//! and [`route`] is the only place that picks its bot (R-0005-1): from the action, its card,
//! what each bot `handles` and `owns`, and the PO's saved rules. When that data can't name
//! exactly one bot, the route is a choice for the PO, never a default (R-0005-3).
//!
//! Pure: the caller loads the card, the team and the rules, and runs what comes out.

use crate::board::BoardCard;
use crate::pipeline::Role;
use crate::team::{self, BOTS};
use anyhow::{Result, bail};
use globset::Glob;
use serde::{Deserialize, Serialize};
use std::fmt;

/// What a next step does. The catalog is closed: anything else is `Unknown`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    CaptureIdea,
    PlanSprint,
    CloseSprint,
    WriteAdr,
    ReviseAdr,
    WriteSpec,
    SplitTasks,
    Implement,
    Design,
    Review,
    Verify,
    Accept,
    RequestChanges,
    Answer,
    Unknown,
}

impl ActionKind {
    /// Every kind, in catalog order.
    pub const ALL: [ActionKind; 15] = [
        Self::CaptureIdea,
        Self::PlanSprint,
        Self::CloseSprint,
        Self::WriteAdr,
        Self::ReviseAdr,
        Self::WriteSpec,
        Self::SplitTasks,
        Self::Implement,
        Self::Design,
        Self::Review,
        Self::Verify,
        Self::Accept,
        Self::RequestChanges,
        Self::Answer,
        Self::Unknown,
    ];

    /// The PO's own decisions (R-0005-2, BR-1 of SPEC-0004).
    pub fn po_only(self) -> bool {
        matches!(self, Self::Accept | Self::RequestChanges | Self::Answer)
    }

    /// Kinds that change code, so they run in a worktree and only coding bots take them (R-0005-6).
    pub fn writes_code(self) -> bool {
        matches!(self, Self::Implement | Self::Design)
    }

    /// The snake_case name used in files: `write_adr`.
    pub fn name(self) -> &'static str {
        match self {
            Self::CaptureIdea => "capture_idea",
            Self::PlanSprint => "plan_sprint",
            Self::CloseSprint => "close_sprint",
            Self::WriteAdr => "write_adr",
            Self::ReviseAdr => "revise_adr",
            Self::WriteSpec => "write_spec",
            Self::SplitTasks => "split_tasks",
            Self::Implement => "implement",
            Self::Design => "design",
            Self::Review => "review",
            Self::Verify => "verify",
            Self::Accept => "accept",
            Self::RequestChanges => "request_changes",
            Self::Answer => "answer",
            Self::Unknown => "unknown",
        }
    }

    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.name() == name.trim())
    }
}

impl fmt::Display for ActionKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.name())
    }
}

/// One next step: what to do, on what, and where the proposal came from.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub kind: ActionKind,
    /// The card or document it is about: `ADR-0007`, `SPEC-0003 · T2`, `FS-005`.
    #[serde(default)]
    pub artifact: Option<String>,
    /// The area of the work (`api`, `web`), when the proposal or the task says it.
    #[serde(default)]
    pub area: Option<String>,
    /// Repo paths the work touches, matched against what bots own.
    #[serde(default)]
    pub paths: Vec<String>,
    /// The command a bot suggested, run as the prompt when there is one.
    #[serde(default)]
    pub command: Option<String>,
    /// Why the proposing bot suggests it.
    #[serde(default)]
    pub why: Option<String>,
    /// The bot that proposed it; `None` when it comes from the board.
    #[serde(default)]
    pub from: Option<Role>,
}

impl Action {
    pub fn new(kind: ActionKind) -> Self {
        Action { kind, artifact: None, area: None, paths: vec![], command: None, why: None, from: None }
    }
}

/// An action kind a bot takes, optionally only in one area: `implement:api`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Handle {
    pub kind: ActionKind,
    pub area: Option<String>,
}

impl Handle {
    /// `implement:api` or `review`.
    pub fn parse(text: &str) -> Result<Handle> {
        let (kind, area) = match text.split_once(':') {
            Some((k, a)) => (k, Some(a.trim().to_string()).filter(|a| !a.is_empty())),
            None => (text, None),
        };
        let Some(kind) = ActionKind::parse(kind) else { bail!("`{text}` is not an action kind (one of {})", names()) };
        if kind.po_only() || kind == ActionKind::Unknown {
            bail!("`{kind}` can't be handled by a bot");
        }
        Ok(Handle { kind, area })
    }

    fn takes(&self, kind: ActionKind, area: Option<&str>) -> bool {
        self.kind == kind && (area.is_none() || self.area.as_deref() == area)
    }
}

impl fmt::Display for Handle {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.area {
            Some(area) => write!(f, "{}:{area}", self.kind),
            None => write!(f, "{}", self.kind),
        }
    }
}

fn names() -> String {
    ActionKind::ALL.iter().map(|k| k.name()).collect::<Vec<_>>().join(", ")
}

/// What one bot takes and which paths are its own, from its team definition.
#[derive(Debug, Clone, PartialEq)]
pub struct Profile {
    pub role: Role,
    pub handles: Vec<Handle>,
    /// Globs of repo paths the bot owns: `src/api/**`.
    pub owns: Vec<String>,
}

impl Profile {
    fn takes(&self, kind: ActionKind, area: Option<&str>) -> bool {
        self.handles.iter().any(|h| h.takes(kind, area))
    }

    fn owns_any(&self, paths: &[String]) -> bool {
        self.owns.iter().filter_map(|g| Glob::new(g).ok()).map(|g| g.compile_matcher()).any(|m| paths.iter().any(|p| m.is_match(p)))
    }
}

/// What a role handles when its definition doesn't say.
pub fn default_handles(role: Role) -> Vec<Handle> {
    use ActionKind::*;
    let list: &[(ActionKind, Option<&str>)] = match role {
        Role::Pm => &[(CaptureIdea, None), (PlanSprint, None), (CloseSprint, None)],
        Role::TechLead => &[(WriteAdr, None), (ReviseAdr, None), (WriteSpec, None), (SplitTasks, None)],
        Role::Backend => &[(Implement, Some("api")), (Implement, Some("db")), (Implement, Some("infra"))],
        Role::Frontend => &[(Implement, Some("web"))],
        Role::Designer => &[(Design, None), (Implement, Some("design"))],
        Role::Qa => &[(Review, None), (Verify, None)],
        Role::Po => &[],
    };
    list.iter().map(|(kind, area)| Handle { kind: *kind, area: area.map(str::to_string) }).collect()
}

/// A routing choice the PO saved ("Remember for this kind of task"), in `.conclave/routing.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedRule {
    pub action: ActionKind,
    /// `None` matches any area.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<String>,
    pub bot: Role,
}

/// Which rule decided a route (BR-6 of SPEC-0005), in the order they apply.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Rule {
    PoOnly,
    StateMachine,
    Implementer,
    Area,
    Owns,
    Capability,
    Saved,
    PoPicks,
}

/// A bot the PO can pick, and why it fits.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Candidate {
    pub role: Role,
    pub reason: String,
}

/// Who runs the action.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Runner {
    /// A bot, on the repo or in its worktree named `worktree`.
    Bot { role: Role, worktree: Option<String> },
    /// The PO: open the document, or the Decision inbox when there is none.
    Po { document: Option<String> },
    /// The data can't name one bot: the PO picks one of these.
    Choose { candidates: Vec<Candidate> },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Route {
    pub runner: Runner,
    pub rule: Rule,
    /// One line the PO can read: "Backend handles implement:api".
    pub reason: String,
}

/// Where `role` runs `action`: coding bots in their own worktree (R-0005-6, R-0003-7).
pub fn place(role: Role, action: &Action) -> Runner {
    let worktree = role.implements_tasks().then(|| action.artifact.clone().unwrap_or_else(|| "run".into()));
    Runner::Bot { role, worktree }
}

/// Bots that may run the action at all: only coding bots write code; any bot otherwise.
pub fn eligible(kind: ActionKind) -> Vec<Role> {
    BOTS.into_iter().filter(|r| !kind.writes_code() || r.implements_tasks()).collect()
}

fn name(role: Role) -> String {
    team::key(role).replace('_', " ")
}

fn bot(role: Role, action: &Action, rule: Rule, reason: String) -> Route {
    Route { runner: place(role, action), rule, reason }
}

/// Route an action (R-0005-1). `card` is the board card for its artifact, when there is one.
pub fn route(action: &Action, card: Option<&BoardCard>, team: &[Profile], rules: &[SavedRule]) -> Route {
    let kind = action.kind;
    if kind.po_only() {
        let document = (kind != ActionKind::Answer).then(|| action.artifact.clone()).flatten();
        return Route { runner: Runner::Po { document }, rule: Rule::PoOnly, reason: format!("only the PO can {}", kind.name().replace('_', " ")) };
    }
    let fit: Vec<&Profile> = team.iter().filter(|p| eligible(kind).contains(&p.role)).collect();
    let area = action.area.as_deref().or(card.and_then(|c| c.area.as_deref()));
    by_card(action, card, &fit)
        .or_else(|| by_area(action, area, &fit))
        .or_else(|| by_owns(action, &fit))
        .or_else(|| by_capability(action, &fit))
        .or_else(|| by_saved(action, area, rules))
        .unwrap_or_else(|| po_picks(action, &fit))
}

/// Rules 2 and 3: the bot that holds the card, then the bot that implements it.
fn by_card(action: &Action, card: Option<&BoardCard>, fit: &[&Profile]) -> Option<Route> {
    let card = card?;
    let holder = fit.iter().find(|p| p.role == card.holder && p.takes(action.kind, None));
    if let Some(p) = holder {
        return Some(bot(p.role, action, Rule::StateMachine, format!("the {} holds {}", name(p.role), card.id)));
    }
    let implementer = card.implementer.filter(|r| action.kind.writes_code() && fit.iter().any(|p| p.role == *r))?;
    Some(bot(implementer, action, Rule::Implementer, format!("the {} implements {}", name(implementer), card.id)))
}

/// One bot decides; several are a choice for the PO; none passes to the next rule.
fn one_or_choose(action: &Action, found: Vec<Candidate>, rule: Rule) -> Option<Route> {
    match found.len() {
        0 => None,
        1 => Some(bot(found[0].role, action, rule, found[0].reason.clone())),
        _ => Some(Route { reason: format!("{} bots fit, pick one", found.len()), runner: Runner::Choose { candidates: found }, rule: Rule::PoPicks }),
    }
}

/// Rule 4: the bots that handle the kind in the action's or the task's area.
fn by_area(action: &Action, area: Option<&str>, fit: &[&Profile]) -> Option<Route> {
    let area = area?;
    let handle = Handle { kind: action.kind, area: Some(area.to_string()) };
    let found = fit.iter().filter(|p| p.handles.contains(&handle)).map(|p| Candidate { role: p.role, reason: format!("the {} handles {handle}", name(p.role)) }).collect();
    one_or_choose(action, found, Rule::Area)
}

/// Rule 5: the bots that own a path the work touches.
fn by_owns(action: &Action, fit: &[&Profile]) -> Option<Route> {
    if action.paths.is_empty() {
        return None;
    }
    let found = fit.iter().filter(|p| p.owns_any(&action.paths)).map(|p| Candidate { role: p.role, reason: format!("the {} owns {}", name(p.role), action.paths.join(", ")) }).collect();
    one_or_choose(action, found, Rule::Owns)
}

/// Rule 6: the only bot that handles the kind in any area. Several go on to the saved rules.
fn by_capability(action: &Action, fit: &[&Profile]) -> Option<Route> {
    let mut found = fit.iter().filter(|p| p.takes(action.kind, None));
    match (found.next(), found.next()) {
        (Some(p), None) => Some(bot(p.role, action, Rule::Capability, format!("only the {} handles {}", name(p.role), action.kind))),
        _ => None,
    }
}

/// Rule 7: the PO's saved rule for this kind and area. One for any area matches every area.
fn by_saved(action: &Action, area: Option<&str>, rules: &[SavedRule]) -> Option<Route> {
    let hit = rules.iter().filter(|r| eligible(action.kind).contains(&r.bot)).find(|r| r.action == action.kind && (r.area.is_none() || r.area.as_deref() == area))?;
    let scope = hit.area.as_deref().map_or(String::new(), |a| format!(" in {a}"));
    Some(bot(hit.bot, action, Rule::Saved, format!("you chose the {} for {}{scope}", name(hit.bot), action.kind)))
}

/// Rule 8: the PO picks, among the bots that handle the kind, or any bot that may run it.
fn po_picks(action: &Action, fit: &[&Profile]) -> Route {
    let capable: Vec<&&Profile> = fit.iter().filter(|p| p.takes(action.kind, None)).collect();
    let candidates = if capable.is_empty() {
        fit.iter().map(|p| Candidate { role: p.role, reason: format!("no bot declares {}", action.kind) }).collect()
    } else {
        capable.iter().map(|p| Candidate { role: p.role, reason: format!("the {} handles {}", name(p.role), handles_of(p, action.kind)) }).collect()
    };
    let reason = match action.kind {
        ActionKind::Unknown => "Studio doesn't know this command, pick the bot".to_string(),
        kind => format!("more than one bot handles {kind}, pick one"),
    };
    Route { runner: Runner::Choose { candidates }, rule: Rule::PoPicks, reason }
}

fn handles_of(p: &Profile, kind: ActionKind) -> String {
    p.handles.iter().filter(|h| h.kind == kind).map(Handle::to_string).collect::<Vec<_>>().join(", ")
}

/// The bot that runs a route, with the PO's pick applied. Returns the runner and whether the
/// PO overrode a route that named a bot.
pub fn resolve(route: &Route, action: &Action, pick: Option<Role>) -> Result<(Runner, bool)> {
    match (&route.runner, pick) {
        (Runner::Po { .. }, _) => bail!("{} is the PO's to do, not a bot's", action.kind),
        (Runner::Bot { role, .. }, None) => Ok((place(*role, action), false)),
        (Runner::Bot { role, .. }, Some(p)) if p == *role => Ok((place(p, action), false)),
        (Runner::Bot { .. }, Some(p)) if eligible(action.kind).contains(&p) => Ok((place(p, action), true)),
        (Runner::Choose { candidates }, Some(p)) if candidates.iter().any(|c| c.role == p) => Ok((place(p, action), false)),
        (Runner::Choose { .. }, None) => bail!("pick the bot that runs {}", action.kind),
        (_, Some(p)) => bail!("the {} can't run {}", name(p), action.kind),
    }
}

#[cfg(test)]
#[path = "route_tests.rs"]
mod tests;
