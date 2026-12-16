//! Which model and effort each bot runs with: team templates, one model for the whole team,
//! and the usage guard that steps support bots down while a plan limit is close.
//!
//! A bot's own model and effort live in its `.conclave/team/<role>.md`. The team-wide choices
//! (the template the team started from, the one-model switch and the guard) live in
//! `.conclave/team/models.toml`. Claude Code takes model aliases (`opus`, `sonnet`, `haiku`),
//! which follow the newest version; Codex models come from `codex app-server` (`model/list`).

use crate::event::{BotEvent, Envelope};
use crate::pipeline::Role;
use crate::team::{self, BotDef, Runtime};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Effort levels, lowest first. Claude Code takes them as `--effort`, Codex as the turn's `effort`.
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

/// Claude Code model aliases, strongest first.
pub const CLAUDE_MODELS: [&str; 3] = ["opus", "sonnet", "haiku"];

/// Bots the usage guard may step down. Tech Lead and Backend never change.
pub const SUPPORT: [Role; 3] = [Role::Pm, Role::Designer, Role::Qa];

/// A starting point for the whole team's models.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Template {
    /// The strongest model and high effort for every bot.
    MaxQuality,
    /// Opus where decisions and code happen, Sonnet elsewhere.
    #[default]
    Balanced,
    /// Opus on the Tech Lead only, light models for the rest.
    Economy,
}

pub const TEMPLATES: [Template; 3] = [Template::MaxQuality, Template::Balanced, Template::Economy];

/// The model and effort a template gives a role, all on Claude Code.
pub fn template_choice(template: Template, role: Role) -> (&'static str, &'static str) {
    match (template, role) {
        (Template::MaxQuality, _) => ("opus", "high"),
        (Template::Balanced, Role::TechLead) => ("opus", "high"),
        (Template::Balanced, Role::Backend) => ("opus", "medium"),
        (Template::Balanced, _) => ("sonnet", "medium"),
        (Template::Economy, Role::TechLead) => ("opus", "medium"),
        (Template::Economy, Role::Backend | Role::Frontend) => ("sonnet", "medium"),
        (Template::Economy, Role::Qa) => ("sonnet", "low"),
        (Template::Economy, _) => ("haiku", "low"),
    }
}

/// Put a bot on what the template gives its role.
pub fn apply_template(def: &mut BotDef, template: Template) {
    let (model, effort) = template_choice(template, def.role);
    def.runtime = Runtime::Claude;
    def.model = Some(model.into());
    def.effort = Some(effort.into());
}

/// What differs between a bot and its role in the template: `model`, `effort`, `runtime`.
pub fn differences(def: &BotDef, template: Template) -> Vec<&'static str> {
    let (model, effort) = template_choice(template, def.role);
    let mut out = vec![];
    if def.runtime != Runtime::Claude {
        out.push("runtime");
    }
    if def.model.as_deref() != Some(model) {
        out.push("model");
    }
    if def.effort.as_deref() != Some(effort) {
        out.push("effort");
    }
    out
}

/// The template every bot matches, or `None` when the team is a custom mix.
pub fn current_template(defs: &[BotDef]) -> Option<Template> {
    TEMPLATES.into_iter().find(|t| defs.iter().all(|d| differences(d, *t).is_empty()))
}

/// One model and effort for every bot, while `enabled`. Per-bot choices are kept.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct TeamModel {
    pub enabled: bool,
    pub runtime: Runtime,
    pub model: String,
    pub effort: String,
}

impl Default for TeamModel {
    fn default() -> Self {
        TeamModel { enabled: false, runtime: Runtime::Claude, model: "opus".into(), effort: "high".into() }
    }
}

/// Step support bots down one level while a plan limit is above `threshold` percent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Guard {
    pub enabled: bool,
    pub threshold: u8,
}

impl Default for Guard {
    fn default() -> Self {
        Guard { enabled: false, threshold: 80 }
    }
}

/// The team-wide choices, kept in `.conclave/team/models.toml`.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct TeamModels {
    /// The template the team was last put on. "Custom" lists the changes from it.
    pub template: Template,
    pub team_model: TeamModel,
    pub guard: Guard,
}

fn settings_path(root: &Path) -> PathBuf {
    team::team_dir(root).join("models.toml")
}

/// The team's choices, or the defaults when the file does not exist.
pub fn load(root: &Path) -> Result<TeamModels> {
    let path = settings_path(root);
    match std::fs::read_to_string(&path) {
        Ok(raw) => toml::from_str(&raw).with_context(|| format!("read {}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(TeamModels::default()),
        Err(e) => Err(e).with_context(|| format!("read {}", path.display())),
    }
}

pub fn save(root: &Path, settings: &TeamModels) -> Result<()> {
    let path = settings_path(root);
    std::fs::create_dir_all(team::team_dir(root)).with_context(|| format!("create {}", team::team_dir(root).display()))?;
    let body = toml::to_string(settings).context("write the team's model settings")?;
    let text = format!("# Conclave Studio: team-wide model choices. Each bot's own model is in its <role>.md.\n{body}");
    std::fs::write(&path, text).with_context(|| format!("write {}", path.display()))
}

/// Put every bot on `template` and remember it as the team's template.
pub fn use_template(root: &Path, template: Template) -> Result<Vec<BotDef>> {
    let mut settings = load(root)?;
    let mut defs = team::load_all(root)?;
    for def in &mut defs {
        apply_template(def, template);
        *def = team::save(root, def)?;
    }
    settings.template = template;
    save(root, &settings)?;
    Ok(defs)
}

/// The fullest plan window of one runtime, as the runs last reported it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlanPeak {
    pub runtime: Runtime,
    pub window: String,
    pub percent: f64,
    pub resets_at_ms: Option<u64>,
}

/// The latest plan usage each runtime reported, by window.
#[derive(Debug, Default)]
pub struct Plans {
    windows: HashMap<Runtime, HashMap<String, (f64, Option<u64>)>>,
    /// The PO chose full models until this time (the limit's reset).
    pub kept_until_ms: Option<u64>,
}

impl Plans {
    pub fn record(&mut self, runtime: Runtime, env: &Envelope) {
        if let BotEvent::PlanUsage { window, used_percent: Some(percent), resets_at_ms, .. } = &env.event {
            self.windows.entry(runtime).or_default().insert(window.clone(), (*percent, *resets_at_ms));
        }
    }

    /// The fullest window over every runtime, if any run reported one that has not reset yet.
    pub fn peak(&self, now_ms: u64) -> Option<PlanPeak> {
        let open = |reset: &Option<u64>| reset.is_none_or(|r| r > now_ms);
        let all = self.windows.iter().flat_map(|(rt, w)| w.iter().map(move |(name, v)| (*rt, name, v)));
        all.filter(|(_, _, (_, reset))| open(reset))
            .max_by(|a, b| a.2.0.total_cmp(&b.2.0))
            .map(|(runtime, window, (percent, resets_at_ms))| PlanPeak { runtime, window: window.clone(), percent: *percent, resets_at_ms: *resets_at_ms })
    }

    /// The window that makes the guard act now, or `None` when it stays out of the way.
    pub fn guarding(&self, guard: &Guard, now_ms: u64) -> Option<PlanPeak> {
        if !guard.enabled || self.kept_until_ms.is_some_and(|until| until > now_ms) {
            return None;
        }
        self.peak(now_ms).filter(|p| p.percent > f64::from(guard.threshold))
    }
}

/// Why a bot runs on what it runs on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    /// Its own file.
    Own,
    /// The one-model switch.
    Team,
    /// Stepped down by the usage guard.
    Guard,
}

/// What a bot actually runs with.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub role: Role,
    pub runtime: Runtime,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub source: Source,
}

fn lower(list: &[&str], value: &str, floor: &str) -> String {
    let at = list.iter().position(|v| *v == value);
    let min = list.iter().position(|v| *v == floor).unwrap_or(0);
    match at {
        Some(i) if i > min => list[i - 1].to_string(),
        _ => value.to_string(),
    }
}

/// One level down: the next lighter Claude model (never below the role's Economy model) and
/// the next lower effort. Codex models are not ranked, so only their effort goes down.
pub fn step_down(role: Role, runtime: Runtime, model: Option<&str>, effort: Option<&str>) -> (Option<String>, Option<String>) {
    let floor = template_choice(Template::Economy, role).0;
    let lighter: Vec<&str> = CLAUDE_MODELS.iter().rev().copied().collect();
    let model = match (runtime, model) {
        (Runtime::Claude, Some(m)) => Some(lower(&lighter, m, floor)),
        (_, m) => m.map(str::to_string),
    };
    (model, effort.map(|e| lower(&EFFORTS, e, "low")))
}

/// What `def` runs with now: the team model when it is on, else its own, stepped down when
/// the guard acts on a support bot whose runtime is the one near its limit.
pub fn effective(def: &BotDef, settings: &TeamModels, guarding: Option<&PlanPeak>) -> Choice {
    let tm = &settings.team_model;
    if tm.enabled {
        return Choice { role: def.role, runtime: tm.runtime, model: Some(tm.model.clone()), effort: Some(tm.effort.clone()), source: Source::Team };
    }
    let own = Choice { role: def.role, runtime: def.runtime, model: def.model.clone(), effort: def.effort.clone(), source: Source::Own };
    match guarding {
        Some(peak) if SUPPORT.contains(&def.role) && peak.runtime == def.runtime => {
            let (model, effort) = step_down(def.role, def.runtime, def.model.as_deref(), def.effort.as_deref());
            if model == own.model && effort == own.effort {
                return own;
            }
            Choice { model, effort, source: Source::Guard, ..own }
        }
        _ => own,
    }
}

/// `def` with what it runs with now, ready to start. A Claude alias left on a bot moved to
/// Codex is dropped, so Codex uses its default model instead of refusing the turn.
pub fn for_run(mut def: BotDef, choice: &Choice) -> BotDef {
    def.runtime = choice.runtime;
    def.model = choice.model.clone().filter(|m| choice.runtime == Runtime::Claude || !CLAUDE_MODELS.contains(&m.as_str()));
    def.effort = choice.effort.clone();
    def
}

/// A model `codex app-server` offers.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CodexModel {
    /// What `turn/start` takes as `model`.
    pub model: String,
    pub display_name: String,
    pub description: String,
    pub efforts: Vec<String>,
    pub default_effort: Option<String>,
    pub is_default: bool,
}

/// How long Studio waits for `codex app-server` to list its models.
const LIST_WAIT: std::time::Duration = std::time::Duration::from_secs(15);

/// The models of a `model/list` response, hidden ones left out.
pub fn parse_model_list(result: &serde_json::Value) -> Vec<CodexModel> {
    let text = |v: &serde_json::Value| v.as_str().unwrap_or_default().to_string();
    let items = result["data"].as_array().map(Vec::as_slice).unwrap_or_default();
    items
        .iter()
        .filter(|m| !m["hidden"].as_bool().unwrap_or(false))
        .map(|m| CodexModel {
            model: text(&m["model"]),
            display_name: text(&m["displayName"]),
            description: text(&m["description"]),
            efforts: m["supportedReasoningEfforts"].as_array().into_iter().flatten().map(|e| text(&e["reasoningEffort"])).collect(),
            default_effort: m["defaultReasoningEffort"].as_str().map(str::to_string),
            is_default: m["isDefault"].as_bool().unwrap_or(false),
        })
        .filter(|m| !m.model.is_empty())
        .collect()
}

/// Ask `codex app-server` (started from `program`) which models the signed-in account can use.
/// It is found on the login shell's PATH, like bot runs: an app started from Finder has a minimal one.
pub fn codex_models(program: &Path) -> Result<Vec<CodexModel>> {
    with_codex(program, list_all)
}

/// Use the same bounded app-server exchange as the model picker.
pub fn codex_limits(program: &Path) -> Result<Vec<BotEvent>> {
    with_codex(program, |stdin, rx| {
        use std::io::Write;
        writeln!(stdin, "{}", serde_json::json!({"id": 2, "method": "account/rateLimits/read"}))?;
        let result = answer(rx, 2)?;
        let limits = result["rateLimitsByLimitId"].get("codex").unwrap_or(&result["rateLimits"]);
        Ok(crate::codex_adapter::plan_usage(limits))
    })
}

fn with_codex<T>(
    program: &Path,
    request: impl FnOnce(&mut std::process::ChildStdin, &std::sync::mpsc::Receiver<String>) -> Result<T>,
) -> Result<T> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::Stdio;
    let mut child = crate::runner::command(program)
        .args(crate::codex_adapter::ARGS)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .with_context(|| format!("start {} app-server", program.display()))?;
    let mut stdin = child.stdin.take().context("codex app-server has no stdin")?;
    let stdout = child.stdout.take().context("codex app-server has no stdout")?;
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    let result = (|| {
        writeln!(stdin, "{}", crate::codex_adapter::initialize(1, env!("CARGO_PKG_VERSION")))?;
        answer(&rx, 1)?;
        writeln!(stdin, "{}", crate::codex_adapter::initialized())?;
        request(&mut stdin, &rx)
    })();
    drop(stdin);
    if let Err(error) = child.kill() && child.try_wait()?.is_none() {
        return Err(error).context("stop codex app-server");
    }
    child.wait().context("wait for codex app-server")?;
    result
}

/// Pages a `model/list` answer may take before Studio stops asking.
const MAX_PAGES: u64 = 20;

/// Initialize, then read every page of `model/list`.
fn list_all(stdin: &mut std::process::ChildStdin, rx: &std::sync::mpsc::Receiver<String>) -> Result<Vec<CodexModel>> {
    use std::io::Write;
    let mut talk = |line: String| writeln!(stdin, "{line}").context("write to codex app-server");
    let mut models = Vec::new();
    let mut cursor: Option<String> = None;
    for id in 2..2 + MAX_PAGES {
        talk(serde_json::json!({"id": id, "method": "model/list", "params": {"cursor": cursor}}).to_string())?;
        let page = answer(rx, id)?;
        models.extend(parse_model_list(&page));
        cursor = page["nextCursor"].as_str().map(str::to_string);
        if cursor.is_none() {
            return Ok(models);
        }
    }
    anyhow::bail!("codex app-server kept paging model/list after {MAX_PAGES} pages")
}

/// The `result` of the response with `id`, skipping notifications.
fn answer(rx: &std::sync::mpsc::Receiver<String>, id: u64) -> Result<serde_json::Value> {
    let deadline = std::time::Instant::now() + LIST_WAIT;
    loop {
        let left = deadline.saturating_duration_since(std::time::Instant::now());
        let line = rx.recv_timeout(left).context("codex app-server did not answer in time")?;
        let Ok(msg) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
        if msg["id"].as_u64() != Some(id) {
            continue;
        }
        if let Some(err) = msg.get("error") {
            anyhow::bail!("codex app-server refused: {}", err["message"].as_str().unwrap_or("unknown error"));
        }
        return Ok(msg["result"].clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_models_reads_every_page_of_model_list() {
        let dir = std::env::temp_dir().join(format!("conclave-codex-list-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("codex");
        let script = r#"#!/bin/sh
while read -r line; do
  case "$line" in
    *'"id":1,'*) echo '{"id":1,"result":{}}' ;;
    *'"id":2,'*) echo '{"method":"note"}'; echo '{"id":2,"result":{"data":[{"model":"gpt-a","displayName":"A"}],"nextCursor":"1"}}' ;;
    *'"id":3,'*) echo '{"id":3,"result":{"data":[{"model":"gpt-b","displayName":"B"}],"nextCursor":null}}' ;;
  esac
done
"#;
        std::fs::write(&fake, script).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let models = codex_models(&fake).unwrap();
        assert_eq!(models.iter().map(|m| m.model.as_str()).collect::<Vec<_>>(), ["gpt-a", "gpt-b"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn team_on(template: Template) -> Vec<BotDef> {
        team::BOTS
            .iter()
            .map(|r| {
                let mut d = team::default_def(*r);
                apply_template(&mut d, template);
                d
            })
            .collect()
    }

    #[test]
    fn the_default_team_is_balanced() {
        let defs: Vec<BotDef> = team::BOTS.iter().map(|r| team::default_def(*r)).collect();
        assert_eq!(current_template(&defs), Some(Template::Balanced));
        let tl = defs.iter().find(|d| d.role == Role::TechLead).unwrap();
        assert_eq!((tl.model.as_deref(), tl.effort.as_deref()), (Some("opus"), Some("high")));
    }

    #[test]
    fn changing_one_bot_makes_the_team_custom() {
        let mut defs = team_on(Template::Economy);
        assert_eq!(current_template(&defs), Some(Template::Economy));
        defs[2].effort = Some("high".into());
        assert_eq!(current_template(&defs), None);
        assert_eq!(differences(&defs[2], Template::Economy), ["effort"]);
    }

    #[test]
    fn the_team_model_wins_over_each_bot() {
        let settings = TeamModels { team_model: TeamModel { enabled: true, ..TeamModel::default() }, ..TeamModels::default() };
        let pm = &team_on(Template::Economy)[0];
        let c = effective(pm, &settings, None);
        assert_eq!((c.model.as_deref(), c.effort.as_deref(), c.source), (Some("opus"), Some("high"), Source::Team));
    }

    #[test]
    fn the_guard_steps_support_bots_down_one_level_and_leaves_the_rest() {
        let defs = team_on(Template::Balanced);
        let peak = PlanPeak { runtime: Runtime::Claude, window: "five_hour".into(), percent: 84.0, resets_at_ms: None };
        let settings = TeamModels::default();
        let run = |role: Role| {
            let c = effective(defs.iter().find(|d| d.role == role).unwrap(), &settings, Some(&peak));
            (c.model.unwrap(), c.effort.unwrap(), c.source)
        };
        assert_eq!(run(Role::Pm), ("haiku".into(), "low".into(), Source::Guard));
        assert_eq!(run(Role::Designer), ("haiku".into(), "low".into(), Source::Guard));
        assert_eq!(run(Role::Qa), ("sonnet".into(), "low".into(), Source::Guard));
        assert_eq!(run(Role::TechLead), ("opus".into(), "high".into(), Source::Own));
        assert_eq!(run(Role::Backend), ("opus".into(), "medium".into(), Source::Own));
    }

    #[test]
    fn the_guard_acts_above_its_threshold_until_the_po_keeps_full_models() {
        let mut plans = Plans::default();
        let usage = |pct: f64| Envelope::new("pm", BotEvent::PlanUsage { window: "five_hour".into(), used_percent: Some(pct), resets_at_ms: Some(2_000), status: crate::event::LimitStatus::Warning });
        let guard = Guard { enabled: true, threshold: 80 };
        plans.record(Runtime::Claude, &usage(79.0));
        assert!(plans.guarding(&guard, 1_000).is_none());
        plans.record(Runtime::Claude, &usage(84.0));
        assert_eq!(plans.guarding(&guard, 1_000).unwrap().percent, 84.0);
        assert!(plans.guarding(&guard, 2_500).is_none(), "the window reset");
        plans.kept_until_ms = Some(2_000);
        assert!(plans.guarding(&guard, 1_000).is_none());
    }

    #[test]
    fn a_bot_moved_to_codex_drops_its_claude_alias() {
        let mut def = team::default_def(Role::Frontend);
        def.runtime = Runtime::Codex;
        let ready = for_run(def.clone(), &effective(&def, &TeamModels::default(), None));
        assert_eq!((ready.model, ready.effort.as_deref()), (None, Some("medium")));
    }

    #[test]
    fn model_list_keeps_visible_models_with_their_efforts() {
        let result = serde_json::json!({"data": [
            {"id": "a", "model": "gpt-6.2-sol", "displayName": "GPT-6.2 Sol", "description": "Everyday coding", "hidden": false, "isDefault": true,
             "defaultReasoningEffort": "medium", "supportedReasoningEfforts": [{"reasoningEffort": "low", "description": ""}, {"reasoningEffort": "high", "description": ""}]},
            {"id": "b", "model": "internal", "displayName": "Hidden", "description": "", "hidden": true, "isDefault": false, "defaultReasoningEffort": "low", "supportedReasoningEfforts": []}
        ], "nextCursor": null});
        let models = parse_model_list(&result);
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].model, "gpt-6.2-sol");
        assert_eq!(models[0].efforts, ["low", "high"]);
        assert_eq!(models[0].default_effort.as_deref(), Some("medium"));
        assert!(models[0].is_default);
    }

    #[test]
    fn settings_round_trip_through_the_file() {
        let dir = std::env::temp_dir().join(format!("models-{}", std::process::id()));
        assert_eq!(load(&dir).unwrap(), TeamModels::default());
        let settings = TeamModels { template: Template::Economy, guard: Guard { enabled: true, threshold: 70 }, ..TeamModels::default() };
        save(&dir, &settings).unwrap();
        let back = load(&dir).unwrap();
        let defs = use_template(&dir, Template::MaxQuality).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(back, settings);
        assert!(defs.iter().all(|d| d.model.as_deref() == Some("opus") && d.effort.as_deref() == Some("high")));
    }
}
