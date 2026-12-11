//! First launch: the steps a new install walks through before the board.
//!
//! The onboarding is shown until it is finished once. That is recorded in the app's data
//! folder, outside every repo, so a fresh install starts empty even when an earlier build
//! left its list of repositories there.

use crate::projects;
use crate::runner;
use crate::team;
use anyhow::{Context, Result, bail};
use conclave::config::{CONFIG_FILE, Config};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

/// Present in the app's data folder once the onboarding was finished.
pub const DONE_FILE: &str = "onboarding-done";

pub fn is_done(dir: &Path) -> bool {
    dir.join(DONE_FILE).is_file()
}

/// Record that the onboarding is over. Unless `import_previous`, the list of repositories
/// keeps only `current`: what an earlier install remembered is dropped from the list (the
/// repositories themselves are not touched).
pub fn finish(dir: &Path, current: Option<&Path>, import_previous: bool) -> Result<()> {
    if !import_previous {
        for old in projects::paths(dir)?.iter().filter(|p| Some(p.as_path()) != current) {
            projects::forget(dir, old)?;
        }
    }
    std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
    let file = dir.join(DONE_FILE);
    std::fs::write(&file, "1\n").with_context(|| format!("cannot write {}", file.display()))
}

/// A command line tool the team relies on next to the runtimes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ToolCheck {
    pub name: String,
    pub ok: bool,
    /// One line for the row: the version and what is set, or what is missing.
    pub detail: String,
}

fn run(program: &str, args: &[&str]) -> std::io::Result<Output> {
    runner::command(Path::new(program)).args(args).stdin(Stdio::null()).output()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).trim().to_string()
}

/// "git version 2.47.0" and "gh version 2.62.0 (2024-11-14)" both give "2.47.0" / "2.62.0".
pub fn version_of(line: &str) -> Option<&str> {
    line.split_whitespace().find(|word| word.starts_with(|c: char| c.is_ascii_digit()))
}

/// The account in `gh auth status`: "Logged in to github.com account NAME (keyring)".
pub fn gh_account(status: &str) -> Option<&str> {
    let rest = status.split("account ").nth(1)?;
    rest.split_whitespace().next()
}

fn missing(name: &str, why: &str) -> ToolCheck {
    ToolCheck { name: name.to_string(), ok: false, detail: why.to_string() }
}

fn version(name: &str) -> std::result::Result<String, ToolCheck> {
    match run(name, &["--version"]) {
        Ok(out) => Ok(version_of(&text(&out.stdout)).unwrap_or("installed").to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(missing(name, "Not installed")),
        Err(e) => Err(missing(name, &format!("cannot run {name}: {e}"))),
    }
}

fn git_setting(key: &str) -> bool {
    run("git", &["config", "--get", key]).is_ok_and(|out| out.status.success() && !text(&out.stdout).is_empty())
}

/// git with an author identity: bots commit in worktrees under the PO's git identity.
pub fn check_git() -> ToolCheck {
    let version = match version("git") {
        Ok(version) => version,
        Err(check) => return check,
    };
    let identity = git_setting("user.name") && git_setting("user.email");
    let note = if identity { "user.name and email set" } else { "set user.name and user.email" };
    ToolCheck { name: "git".to_string(), ok: identity, detail: format!("git {version} · {note}") }
}

/// The GitHub CLI, which coding bots use to open pull requests.
pub fn check_gh() -> ToolCheck {
    let version = match version("gh") {
        Ok(version) => version,
        Err(check) => return check,
    };
    let (ok, note) = match run("gh", &["auth", "status"]) {
        Ok(out) if out.status.success() => {
            let said = format!("{}\n{}", text(&out.stdout), text(&out.stderr));
            (true, gh_account(&said).map_or_else(|| "signed in".to_string(), |who| format!("signed in as {who}")))
        }
        Ok(_) => (false, "not signed in: run gh auth login".to_string()),
        Err(e) => (false, format!("cannot run gh: {e}")),
    };
    ToolCheck { name: "gh".to_string(), ok, detail: format!("gh {version} · {note}") }
}

pub fn check_tools() -> Vec<ToolCheck> {
    vec![check_git(), check_gh()]
}

/// What the first-project step shows about a folder before anything is written to it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RepoInfo {
    pub path: String,
    pub name: String,
    pub is_git: bool,
    pub branch: Option<String>,
    pub stack: Vec<String>,
    /// none | openspec | spec-kit | gsd | multiple
    pub framework: String,
    /// Whether it already has a conclave config.
    pub initialized: bool,
}

/// The checked-out branch, read from `.git/HEAD`. None for a detached head or a worktree file.
fn branch(root: &Path) -> Option<String> {
    let head = std::fs::read_to_string(root.join(".git").join("HEAD")).ok()?;
    head.trim().strip_prefix("ref: refs/heads/").map(str::to_string)
}

pub fn inspect(root: &Path) -> Result<RepoInfo> {
    if !root.is_dir() {
        bail!("{} is not a folder", root.display());
    }
    let found = conclave::detect::run(root);
    let name = root.file_name().map_or_else(|| root.display().to_string(), |n| n.to_string_lossy().into_owned());
    Ok(RepoInfo {
        path: root.display().to_string(),
        name,
        is_git: root.join(".git").exists(),
        branch: branch(root),
        stack: found.stack,
        framework: found.framework,
        initialized: root.join(CONFIG_FILE).is_file(),
    })
}

/// The choices of the first-project step. Anything left out keeps what `conclave init --yes` picks.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct InitOptions {
    pub lang: Option<String>,
    pub framework: Option<String>,
    pub team_mode: Option<String>,
}

fn pick(value: Option<String>, allowed: &[&str], what: &str) -> Result<Option<String>> {
    match value {
        Some(v) if !allowed.contains(&v.as_str()) => bail!("{what} must be one of: {}", allowed.join(", ")),
        other => Ok(other),
    }
}

/// The config `conclave init` would write for `root`, with the PO's choices applied.
pub fn config_for(root: &Path, options: InitOptions) -> Result<Config> {
    let found = conclave::detect::run(root);
    let detected = if found.framework == "multiple" { "none" } else { found.framework.as_str() };
    let mut cfg = Config::defaults(detected, found.stack);
    if let Some(lang) = pick(options.lang, &["en", "es"], "the document language")? {
        cfg.lang = lang;
    }
    if let Some(framework) = pick(options.framework, &["none", "openspec", "spec-kit", "gsd"], "the SDD framework")? {
        cfg.framework = framework;
    }
    if let Some(mode) = pick(options.team_mode, &["solo", "team"], "the team mode")? {
        cfg.team_mode = mode;
    }
    Ok(cfg)
}

/// Set `root` up for conclave and for the team: the config, the document folders and the six
/// bot definitions with their defaults. Refuses a repository that already has a config.
pub fn init(root: &Path, options: InitOptions) -> Result<Vec<PathBuf>> {
    if root.join(CONFIG_FILE).exists() {
        bail!("this repository already has a conclave config");
    }
    let cfg = config_for(root, options)?;
    cfg.install(root)?;
    // Studio's own state stays out of git too (R-0003-6).
    if !crate::repair::missing_ignores(root)?.is_empty() {
        crate::repair::apply(root, &["gitignore".to_string()])?;
    }
    let mut written = vec![root.join(CONFIG_FILE)];
    for dir in [&cfg.idea_dir, &cfg.adr_dir, &cfg.spec_dir, &cfg.sprint_dir] {
        let path = root.join(dir);
        std::fs::create_dir_all(&path).with_context(|| format!("cannot create {}", path.display()))?;
        written.push(path);
    }
    for role in team::BOTS {
        let def = team::save(root, &team::default_def(role))?;
        written.push(root.join(def.path));
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-onboarding-{name}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).unwrap();
        }
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn onboarding_reads_versions_and_the_gh_account() {
        assert_eq!(version_of("git version 2.47.0"), Some("2.47.0"));
        assert_eq!(version_of("gh version 2.62.0 (2024-11-14)"), Some("2.62.0"));
        assert_eq!(version_of("no digits here"), None);
        assert_eq!(gh_account("github.com\n  ✓ Logged in to github.com account octocat (keyring)\n"), Some("octocat"));
        assert_eq!(gh_account("You are not logged into any GitHub hosts."), None);
    }

    #[test]
    fn onboarding_finish_starts_empty_unless_the_previous_list_is_imported() {
        let dir = scratch("finish");
        let (old, new) = (dir.join("old"), dir.join("new"));
        projects::remember(&dir, &old).unwrap();
        projects::remember(&dir, &new).unwrap();
        assert!(!is_done(&dir));
        finish(&dir, Some(&new), false).unwrap();
        assert!(is_done(&dir));
        assert_eq!(projects::paths(&dir).unwrap(), std::slice::from_ref(&new));

        let keep = scratch("finish-import");
        projects::remember(&keep, &old).unwrap();
        projects::remember(&keep, &new).unwrap();
        finish(&keep, Some(&new), true).unwrap();
        assert_eq!(projects::paths(&keep).unwrap(), [new, old]);
    }

    #[test]
    fn onboarding_init_writes_the_config_the_folders_and_the_team() {
        let root = scratch("init");
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::write(root.join("Cargo.toml"), "[package]\n").unwrap();
        let before = inspect(&root).unwrap();
        assert_eq!((before.is_git, before.branch.as_deref(), before.initialized), (true, Some("main"), false));
        assert_eq!(before.stack, ["Rust"]);

        let options = InitOptions { lang: Some("es".into()), framework: None, team_mode: Some("team".into()) };
        init(&root, options).unwrap();
        let cfg = Config::load(&root).unwrap();
        assert_eq!((cfg.lang.as_str(), cfg.team_mode.as_str(), cfg.framework.as_str()), ("es", "team", "none"));
        assert!(root.join("docs/adr").is_dir() && root.join("docs/specs").is_dir() && root.join("docs/ideas").is_dir());
        assert_eq!(std::fs::read_dir(team::team_dir(&root)).unwrap().count(), team::BOTS.len());
        assert!(inspect(&root).unwrap().initialized);
        assert!(init(&root, InitOptions::default()).is_err());
    }

    #[test]
    fn onboarding_init_refuses_values_conclave_does_not_know() {
        let root = scratch("bad");
        let err = init(&root, InitOptions { lang: Some("fr".into()), ..Default::default() }).unwrap_err();
        assert!(err.to_string().contains("document language"), "{err}");
        assert!(!root.join(CONFIG_FILE).exists());
    }
}
