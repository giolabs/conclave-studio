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
    /// Agent harness files found: CLAUDE.md, AGENTS.md, .claude/rules/*.md ...
    pub harness: Vec<String>,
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
        harness: found.harness,
    })
}

/// The answers of the setup wizard. Anything left out keeps what `conclave init --yes` picks.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct InitOptions {
    pub lang: Option<String>,
    pub framework: Option<String>,
    pub team_mode: Option<String>,
    #[serde(default)]
    pub idea_dir: Option<String>,
    #[serde(default)]
    pub adr_dir: Option<String>,
    #[serde(default)]
    pub spec_dir: Option<String>,
    #[serde(default)]
    pub sprint_dir: Option<String>,
    #[serde(default)]
    pub idea_prefix: Option<String>,
    #[serde(default)]
    pub adr_prefix: Option<String>,
    #[serde(default)]
    pub spec_prefix: Option<String>,
    #[serde(default)]
    pub sprint_prefix: Option<String>,
    #[serde(default)]
    pub sources: Option<Vec<String>>,
}

/// The research sources `conclave init` offers.
pub const SOURCES: [&str; 5] = ["docs", "web", "repo", "github", "tracker"];

fn pick(value: Option<String>, allowed: &[&str], what: &str) -> Result<Option<String>> {
    match value {
        Some(v) if !allowed.contains(&v.as_str()) => bail!("{what} must be one of: {}", allowed.join(", ")),
        other => Ok(other),
    }
}

/// A document folder inside the repository: relative, and never above its root.
fn folder(value: Option<String>, what: &str) -> Result<Option<String>> {
    let Some(raw) = value else { return Ok(None) };
    let dir = raw.trim().trim_end_matches('/').to_string();
    let path = Path::new(&dir);
    let inside = !dir.is_empty() && path.is_relative() && path.components().all(|c| matches!(c, std::path::Component::Normal(_)));
    if !inside {
        bail!("the {what} folder must be a path inside the repository, like docs/adr");
    }
    Ok(Some(dir))
}

/// An id prefix like ADR: capital letters and digits, so ids stay one word.
fn prefix(value: Option<String>, what: &str) -> Result<Option<String>> {
    let Some(raw) = value else { return Ok(None) };
    let fits = (1..=12).contains(&raw.len()) && raw.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    if !fits {
        bail!("the {what} prefix must be 1 to 12 capital letters or digits, like ADR");
    }
    Ok(Some(raw))
}

fn sources(value: Option<Vec<String>>) -> Result<Option<Vec<String>>> {
    let Some(list) = value else { return Ok(None) };
    if let Some(bad) = list.iter().find(|s| !SOURCES.contains(&s.as_str())) {
        bail!("`{bad}` is not a research source; use: {}", SOURCES.join(", "));
    }
    // Keep conclave's own order, whatever order they were ticked in.
    Ok(Some(SOURCES.iter().filter(|s| list.iter().any(|l| l == *s)).map(|s| s.to_string()).collect()))
}

fn set(slot: &mut String, value: Option<String>) {
    if let Some(value) = value {
        *slot = value;
    }
}

/// The config `conclave init` would write for `root`, with the PO's answers applied.
pub fn config_for(root: &Path, options: InitOptions) -> Result<Config> {
    let found = conclave::detect::run(root);
    let detected = if found.framework == "multiple" { "none" } else { found.framework.as_str() };
    let mut cfg = Config::defaults(detected, found.stack);
    set(&mut cfg.lang, pick(options.lang, &["en", "es"], "the document language")?);
    set(&mut cfg.framework, pick(options.framework, &["none", "openspec", "spec-kit", "gsd"], "the SDD framework")?);
    set(&mut cfg.team_mode, pick(options.team_mode, &["solo", "team"], "the team mode")?);
    set(&mut cfg.idea_dir, folder(options.idea_dir, "idea")?);
    set(&mut cfg.adr_dir, folder(options.adr_dir, "ADR")?);
    set(&mut cfg.spec_dir, folder(options.spec_dir, "spec")?);
    set(&mut cfg.sprint_dir, folder(options.sprint_dir, "sprint")?);
    set(&mut cfg.idea_prefix, prefix(options.idea_prefix, "idea")?);
    set(&mut cfg.adr_prefix, prefix(options.adr_prefix, "ADR")?);
    set(&mut cfg.spec_prefix, prefix(options.spec_prefix, "spec")?);
    set(&mut cfg.sprint_prefix, prefix(options.sprint_prefix, "sprint")?);
    if let Some(list) = sources(options.sources)? {
        cfg.sources = list;
    }
    Ok(cfg)
}

/// A document folder as the wizard shows it before anything is written.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FolderPreview {
    pub path: String,
    pub exists: bool,
    /// Markdown files already in it: they are indexed, never moved.
    pub files: usize,
}

/// What setting up with these answers would write.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct InitPreview {
    pub config: Config,
    /// `.conclave/config.toml` exactly as it would be written.
    pub toml: String,
    pub folders: Vec<FolderPreview>,
}

fn markdown_files(dir: &Path) -> usize {
    std::fs::read_dir(dir).map_or(0, |entries| entries.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "md")).count())
}

/// The setup wizard's live preview. Reads the repository, writes nothing.
pub fn preview(root: &Path, options: InitOptions) -> Result<InitPreview> {
    let config = config_for(root, options)?;
    let toml = format!("# conclave configuration. Edit it by hand or run `conclave init --force`.\n{}", toml::to_string_pretty(&config)?);
    let folders = [&config.idea_dir, &config.adr_dir, &config.spec_dir, &config.sprint_dir]
        .into_iter()
        .map(|dir| {
            let path = root.join(dir);
            FolderPreview { path: dir.clone(), exists: path.is_dir(), files: markdown_files(&path) }
        })
        .collect();
    Ok(InitPreview { config, toml, folders })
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

        let options = InitOptions { lang: Some("es".into()), team_mode: Some("team".into()), ..Default::default() };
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

    #[test]
    fn onboarding_init_takes_the_folders_prefixes_and_sources() {
        let root = scratch("wizard");
        std::fs::create_dir_all(root.join("docs/specs")).unwrap();
        std::fs::write(root.join("docs/specs/old.md"), "# Old\n").unwrap();
        let options = InitOptions {
            adr_dir: Some("docs/decisions/".into()),
            adr_prefix: Some("DEC".into()),
            sources: Some(vec!["github".into(), "docs".into()]),
            ..Default::default()
        };
        let seen = preview(&root, options.clone()).unwrap();
        assert_eq!(seen.config.adr_dir, "docs/decisions");
        assert_eq!(seen.config.sources, ["docs", "github"]);
        assert!(seen.toml.contains("adr_prefix = \"DEC\""), "{}", seen.toml);
        let specs = seen.folders.iter().find(|f| f.path == "docs/specs").unwrap();
        assert_eq!((specs.exists, specs.files), (true, 1));
        assert!(!root.join(CONFIG_FILE).exists(), "a preview writes nothing");

        init(&root, options).unwrap();
        let cfg = Config::load(&root).unwrap();
        assert_eq!((cfg.adr_dir.as_str(), cfg.adr_prefix.as_str()), ("docs/decisions", "DEC"));
        assert!(root.join("docs/decisions").is_dir());
    }

    #[test]
    fn onboarding_init_keeps_folders_inside_the_repo_and_prefixes_plain() {
        let root = scratch("wizard-bad");
        for options in [
            InitOptions { adr_dir: Some("../elsewhere".into()), ..Default::default() },
            InitOptions { spec_dir: Some("/tmp/specs".into()), ..Default::default() },
            InitOptions { idea_dir: Some(" ".into()), ..Default::default() },
            InitOptions { adr_prefix: Some("adr-".into()), ..Default::default() },
            InitOptions { sources: Some(vec!["slack".into()]), ..Default::default() },
        ] {
            assert!(preview(&root, options.clone()).is_err(), "{options:?}");
        }
    }
}
