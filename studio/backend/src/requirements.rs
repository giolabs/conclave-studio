//! What Studio needs to run: the tools on this Mac and the pieces in the open repository.
//!
//! This module only reports. Installing, updating and repairing live in `install` and
//! `repair`, and run only after the PO clicks.

use crate::install::Tool;
use crate::onboarding::version_of;
use crate::repair::{self, PluginState};
use crate::runner;
use crate::setup::{self, RuntimeCheck};
use crate::team::{self, Runtime};
use conclave::config::{CONFIG_FILE, Config};
use anyhow::Result;
use serde::Serialize;
use std::path::Path;
use std::process::{Output, Stdio};

/// The oldest Codex the app-server adapter was generated for.
pub const MIN_CODEX: &str = "0.175.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Ready,
    Outdated,
    Missing,
    Incomplete,
    /// Not there, and nothing depends on it.
    Optional,
}

/// What the row's button does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Install,
    Update,
    SignIn,
    /// Show the files a repair would write before writing them.
    Review,
    /// Run the repository setup (`conclave init`).
    Setup,
    /// Link the `conclave` command into a folder of the PO's PATH.
    AddToPath,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Mac,
    Project,
}

/// One row of the requirements screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Requirement {
    pub id: String,
    pub scope: Scope,
    pub name: String,
    pub detail: String,
    pub status: Status,
    /// The words in the status pill.
    pub pill: String,
    pub action: Option<Action>,
}

fn row(id: &str, scope: Scope, name: &str, detail: String, status: Status, pill: &str, action: Option<Action>) -> Requirement {
    Requirement { id: id.to_string(), scope, name: name.to_string(), detail, status, pill: pill.to_string(), action }
}

fn ready(id: &str, scope: Scope, name: &str, detail: String) -> Requirement {
    row(id, scope, name, detail, Status::Ready, "Ready", None)
}

/// "0.175.0", "codex-cli 0.175.0" and "2.1.341 (Claude Code)" all give their three numbers.
pub fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let word = version_of(text)?;
    let mut parts = word.split(|c: char| !c.is_ascii_digit()).filter(|p| !p.is_empty()).map(str::parse::<u64>);
    Some((parts.next()?.ok()?, parts.next()?.ok()?, parts.next().and_then(Result::ok).unwrap_or(0)))
}

/// Whether `found` is `min` or newer. A version that cannot be read counts as old.
pub fn at_least(found: &str, min: &str) -> bool {
    match (parse_version(found), parse_version(min)) {
        (Some(found), Some(min)) => found >= min,
        _ => false,
    }
}

fn short_version(check: &RuntimeCheck) -> String {
    check.version.as_deref().and_then(version_of).unwrap_or("unknown version").to_string()
}

/// A runtime's row. `min` is the oldest version Studio can drive, when there is one.
pub fn runtime_row(check: &RuntimeCheck, min: Option<&str>) -> Requirement {
    let (id, name) = match check.runtime {
        Runtime::Claude => ("claude", "Claude Code"),
        Runtime::Codex => ("codex", "Codex"),
    };
    let program = check.runtime.program();
    if !check.installed {
        return match check.runtime {
            Runtime::Claude => row(id, Scope::Mac, name, "Runs the bots by default".into(), Status::Missing, "Missing", Some(Action::Install)),
            Runtime::Codex => row(id, Scope::Mac, name, "Optional: a second runtime you can pick per bot".into(), Status::Optional, "Not installed", Some(Action::Install)),
        };
    }
    let version = short_version(check);
    if let Some(min) = min.filter(|min| !at_least(&version, min)) {
        return row(id, Scope::Mac, name, format!("{program} {version} · Studio needs {min} or newer"), Status::Outdated, "Outdated", Some(Action::Update));
    }
    if !check.logged_in {
        return row(id, Scope::Mac, name, format!("{program} {version} · not signed in"), Status::Incomplete, "Not signed in", Some(Action::SignIn));
    }
    ready(id, Scope::Mac, name, format!("{program} {version} · signed in"))
}

fn run(program: &str, args: &[&str]) -> std::io::Result<Output> {
    runner::command(Path::new(program)).args(args).stdin(Stdio::null()).output()
}

/// The version a tool prints, or `None` when it is not on the PATH.
fn tool_version(program: &str) -> Result<Option<String>> {
    match run(program, &["--version"]) {
        Ok(out) if out.status.success() => Ok(Some(version_of(String::from_utf8_lossy(&out.stdout).trim()).unwrap_or("unknown version").to_string())),
        // macOS ships a `git` stub that fails until the Command Line Tools are installed.
        Ok(_) => Ok(None),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(anyhow::anyhow!("cannot run {program}: {e}")),
    }
}

fn succeeds(program: &str, args: &[&str]) -> bool {
    run(program, args).is_ok_and(|out| out.status.success() && !out.stdout.is_empty())
}

pub fn git_row(version: Option<&str>, identity: bool) -> Requirement {
    let Some(version) = version else {
        return row("git", Scope::Mac, "git", "Bots work on branches and worktrees".into(), Status::Missing, "Missing", Some(Action::Install));
    };
    if !identity {
        let detail = format!("git {version} · set user.name and user.email with git config --global");
        return row("git", Scope::Mac, "git", detail, Status::Incomplete, "No identity", None);
    }
    ready("git", Scope::Mac, "git", format!("git {version} · user.name and user.email set"))
}

pub fn gh_row(version: Option<&str>, signed_in: bool) -> Requirement {
    let name = "GitHub CLI (gh)";
    let Some(version) = version else {
        return row("gh", Scope::Mac, name, "Needed to open pull requests for coding bots".into(), Status::Missing, "Missing", Some(Action::Install));
    };
    if !signed_in {
        return row("gh", Scope::Mac, name, format!("gh {version} · not signed in"), Status::Incomplete, "Not signed in", Some(Action::SignIn));
    }
    ready("gh", Scope::Mac, name, format!("gh {version} · signed in"))
}

pub fn conclave_row(version: Option<&str>) -> Requirement {
    let name = "conclave command";
    match version {
        Some(version) => ready("conclave", Scope::Mac, name, format!("conclave {version} on your PATH")),
        None => row("conclave", Scope::Mac, name, "Built into Studio. Optional: adds conclave to your terminal and to Claude Code".into(), Status::Optional, "Not on PATH", Some(Action::AddToPath)),
    }
}

/// The tools every project uses, as this Mac has them now.
pub fn check_mac() -> Result<Vec<Requirement>> {
    let runtimes = setup::check_all();
    let min = |runtime| (runtime == Runtime::Codex).then_some(MIN_CODEX);
    let mut rows: Vec<Requirement> = runtimes.iter().map(|check| runtime_row(check, min(check.runtime))).collect();
    let git = tool_version("git")?;
    let identity = git.is_some() && succeeds("git", &["config", "--get", "user.name"]) && succeeds("git", &["config", "--get", "user.email"]);
    rows.push(git_row(git.as_deref(), identity));
    let gh = tool_version("gh")?;
    let signed_in = gh.is_some() && run("gh", &["auth", "status"]).is_ok_and(|out| out.status.success());
    rows.push(gh_row(gh.as_deref(), signed_in));
    rows.push(conclave_row(tool_version("conclave")?.as_deref()));
    Ok(rows)
}

fn config_row(root: &Path) -> Result<Requirement> {
    let name = "conclave config";
    if !root.join(CONFIG_FILE).is_file() {
        return Ok(row("config", Scope::Project, name, "No .conclave/config.toml yet".into(), Status::Missing, "Missing", Some(Action::Setup)));
    }
    let cfg = Config::load(root)?;
    let framework = if cfg.framework == "none" { "no SDD framework".to_string() } else { cfg.framework.clone() };
    Ok(ready("config", Scope::Project, name, format!("{CONFIG_FILE} · lang {} · {framework}", cfg.lang)))
}

fn team_row(root: &Path) -> Requirement {
    let name = "Bot definitions";
    let missing = repair::missing_bots(root);
    let all = team::BOTS.len();
    if missing.is_empty() {
        return ready("team", Scope::Project, name, format!(".conclave/team/ has all {all} bots"));
    }
    let names: Vec<String> = missing.iter().map(|role| team::slug(*role)).collect();
    let detail = format!(".conclave/team/ has {} of {all} bots (missing {})", all - missing.len(), names.join(", "));
    row("team", Scope::Project, name, detail, Status::Incomplete, "Incomplete", Some(Action::Review))
}

fn plugin_row(root: &Path, home: Option<&Path>) -> Result<Requirement> {
    let name = "conclave plugin for Claude Code";
    match repair::plugin_state(root, home)? {
        PluginState::Enabled => return Ok(ready("plugin", Scope::Project, name, "Enabled: bots on Claude Code get the conclave skills".into())),
        PluginState::Legacy => {
            let detail = format!("Enabled under its old name {}. Install renames it to {}", repair::LEGACY_PLUGIN_ID, repair::PLUGIN_ID);
            return Ok(row("plugin", Scope::Project, name, detail, Status::Outdated, "Old name", Some(Action::Install)));
        }
        PluginState::Off => {}
    }
    Ok(row("plugin", Scope::Project, name, "Skills for ADRs, specs and checks, for bots running on Claude Code".into(), Status::Missing, "Not installed", Some(Action::Install)))
}

fn gitignore_row(root: &Path) -> Result<Requirement> {
    let name = ".gitignore entries";
    let missing = repair::missing_ignores(root)?;
    if missing.is_empty() {
        return Ok(ready("gitignore", Scope::Project, name, ".conclave/studio/ and the local memory are ignored".into()));
    }
    Ok(row("gitignore", Scope::Project, name, format!("Not ignored yet: {}", missing.join(", ")), Status::Incomplete, "Incomplete", Some(Action::Review)))
}

/// The pieces the open repository needs. A repository without a config only says so.
pub fn check_project(root: &Path, home: Option<&Path>) -> Result<Vec<Requirement>> {
    let config = config_row(root)?;
    if config.status != Status::Ready {
        return Ok(vec![config]);
    }
    Ok(vec![config, team_row(root), plugin_row(root, home)?, gitignore_row(root)?])
}

/// The tool a Mac row's button acts on.
pub fn tool(id: &str) -> Option<Tool> {
    Tool::ALL.into_iter().find(|tool| tool.id() == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(runtime: Runtime, version: Option<&str>, logged_in: bool) -> RuntimeCheck {
        RuntimeCheck { runtime, installed: version.is_some(), version: version.map(str::to_string), logged_in, detail: None, fix: None }
    }

    #[test]
    fn versions_compare_by_number() {
        assert_eq!(parse_version("codex-cli 0.175.0"), Some((0, 175, 0)));
        assert_eq!(parse_version("2.1.341 (Claude Code)"), Some((2, 1, 341)));
        assert_eq!(parse_version("git version 2.47"), Some((2, 47, 0)));
        assert!(at_least("0.175.0", MIN_CODEX) && at_least("0.200.1", MIN_CODEX) && at_least("1.0.0", MIN_CODEX));
        assert!(!at_least("0.174.9", MIN_CODEX) && !at_least("unknown", MIN_CODEX));
    }

    #[test]
    fn an_old_codex_is_outdated_before_anything_else() {
        let old = runtime_row(&check(Runtime::Codex, Some("codex-cli 0.174.0"), false), Some(MIN_CODEX));
        assert_eq!((old.status, old.action), (Status::Outdated, Some(Action::Update)));
        assert_eq!(old.detail, "codex 0.174.0 · Studio needs 0.175.0 or newer");
        let signed_out = runtime_row(&check(Runtime::Codex, Some("codex-cli 0.175.0"), false), Some(MIN_CODEX));
        assert_eq!((signed_out.status, signed_out.action), (Status::Incomplete, Some(Action::SignIn)));
        let ok = runtime_row(&check(Runtime::Claude, Some("2.1.341 (Claude Code)"), true), None);
        assert_eq!((ok.status, ok.detail.as_str()), (Status::Ready, "claude 2.1.341 · signed in"));
    }

    #[test]
    fn a_missing_codex_is_optional_and_a_missing_claude_is_not() {
        assert_eq!(runtime_row(&check(Runtime::Codex, None, false), Some(MIN_CODEX)).status, Status::Optional);
        assert_eq!(runtime_row(&check(Runtime::Claude, None, false), None).status, Status::Missing);
    }

    #[test]
    fn tool_rows_say_what_is_missing() {
        assert_eq!(git_row(None, false).action, Some(Action::Install));
        assert_eq!(git_row(Some("2.47.1"), false).pill, "No identity");
        assert_eq!(gh_row(Some("2.62.0"), false).action, Some(Action::SignIn));
        assert_eq!(gh_row(Some("2.62.0"), true).status, Status::Ready);
        assert_eq!((conclave_row(None).status, conclave_row(None).action), (Status::Optional, Some(Action::AddToPath)));
        assert_eq!(conclave_row(Some("0.1.1")).status, Status::Ready);
    }

    #[test]
    fn a_repo_without_config_only_reports_that() {
        let dir = std::env::temp_dir().join(format!("conclave-req-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let rows = check_project(&dir, None).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].action, Some(Action::Setup));
        crate::onboarding::init(&dir, Default::default()).unwrap();
        let rows = check_project(&dir, None).unwrap();
        let by = |id: &str| rows.iter().find(|r| r.id == id).unwrap();
        assert_eq!(by("config").status, Status::Ready);
        assert_eq!(by("team").status, Status::Ready);
        assert_eq!(by("plugin").action, Some(Action::Install));
        assert_eq!(by("gitignore").status, Status::Ready, "init ignores Studio's state too");
        std::fs::write(dir.join(".gitignore"), "/target\n").unwrap();
        assert_eq!(check_project(&dir, None).unwrap()[3].detail, "Not ignored yet: .conclave/studio/, .conclave/memory.idx");
        std::fs::remove_file(dir.join(".conclave/team/qa.md")).unwrap();
        assert!(check_project(&dir, None).unwrap()[1].detail.contains("5 of 6 bots (missing qa)"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
