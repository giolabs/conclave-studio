//! Installing and updating the tools Studio relies on, with each tool's official method.
//!
//! A plan lists the methods and the exact command of each one. Nothing here runs on its own:
//! the app runs a command only after the PO picks a method and clicks, and the webview can
//! only name a tool and a method, never pass a command line. Studio never uses sudo, never
//! edits a shell profile and never installs Homebrew.

use crate::repair;
use crate::runner;
use anyhow::{Context, Result, bail};
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Claude,
    Codex,
    Git,
    Gh,
    /// The conclave plugin for Claude Code, enabled for the open repository.
    Plugin,
}

impl Tool {
    pub const ALL: [Tool; 5] = [Tool::Claude, Tool::Codex, Tool::Git, Tool::Gh, Tool::Plugin];

    pub fn id(self) -> &'static str {
        match self {
            Tool::Claude => "claude",
            Tool::Codex => "codex",
            Tool::Git => "git",
            Tool::Gh => "gh",
            Tool::Plugin => "plugin",
        }
    }

    fn name(self) -> &'static str {
        match self {
            Tool::Claude => "Claude Code",
            Tool::Codex => "Codex",
            Tool::Git => "git",
            Tool::Gh => "GitHub CLI",
            Tool::Plugin => "the conclave plugin",
        }
    }
}

/// How a tool that is already there was installed, which is also how it is updated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Origin {
    Brew,
    Npm,
    /// The vendor's own install script.
    Script,
}

/// Tell the origin from where the program really lives (symlinks resolved).
pub fn origin_of(real_path: &str) -> Origin {
    if ["/Caskroom/", "/Cellar/", "/homebrew/", "/linuxbrew/"].iter().any(|part| real_path.contains(part)) {
        Origin::Brew
    } else if real_path.contains("node_modules") {
        Origin::Npm
    } else {
        Origin::Script
    }
}

/// What this Mac has that decides which methods are offered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Env {
    pub brew: bool,
    pub npm: bool,
    /// Set when the tool is installed: the plan is then an update.
    pub origin: Option<Origin>,
}

fn find(program: &str) -> Option<PathBuf> {
    let path = runner::search_path().or_else(|| std::env::var("PATH").ok())?;
    std::env::split_paths(&path).map(|dir| dir.join(program)).find(|file| file.is_file())
}

/// Look at this Mac for `tool`.
pub fn env_for(tool: Tool) -> Env {
    let origin = find(tool.id()).and_then(|path| std::fs::canonicalize(path).ok()).map(|real| origin_of(&real.to_string_lossy()));
    Env { brew: find("brew").is_some(), npm: find("npm").is_some(), origin }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Method {
    pub id: String,
    pub title: String,
    pub note: String,
    pub recommended: bool,
    /// The exact line Studio runs, shown before anything happens.
    pub command: String,
    /// Where the command comes from, for the PO to check.
    pub source: String,
    /// The button that runs it.
    pub run_label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Plan {
    pub tool: String,
    pub title: String,
    pub summary: String,
    pub update: bool,
    pub methods: Vec<Method>,
}

fn method(id: &str, title: &str, note: &str, command: &str, source: &str, run_label: &str) -> Method {
    Method { id: id.into(), title: title.into(), note: note.into(), recommended: false, command: command.into(), source: source.into(), run_label: run_label.into() }
}

const CLAUDE_DOCS: &str = "code.claude.com/docs/en/setup";
const CODEX_DOCS: &str = "github.com/openai/codex";

fn claude_methods(update: bool) -> Vec<(Origin, Method)> {
    let label = if update { "Run update" } else { "Run install" };
    let script = if update { "claude update" } else { "curl -fsSL https://claude.ai/install.sh | bash" };
    let brew = if update { "brew upgrade --cask claude-code" } else { "brew install --cask claude-code" };
    vec![
        (Origin::Script, method("script", "Official installer", "Anthropic's own script. Installs to ~/.local/bin and updates itself.", script, CLAUDE_DOCS, label)),
        (Origin::Brew, method("brew", "Homebrew", "No password needed. Update later with brew upgrade --cask claude-code.", brew, "formulae.brew.sh/cask/claude-code", label)),
        (Origin::Npm, method("npm", "npm", "The global npm package.", "npm install -g @anthropic-ai/claude-code@latest", CLAUDE_DOCS, label)),
    ]
}

fn codex_methods(update: bool) -> Vec<(Origin, Method)> {
    let label = if update { "Run update" } else { "Run install" };
    let brew = if update { "brew upgrade --cask codex" } else { "brew install --cask codex" };
    vec![
        (Origin::Script, method("script", "Official installer", "OpenAI's own script.", "curl -fsSL https://chatgpt.com/codex/install.sh | sh", CODEX_DOCS, label)),
        (Origin::Brew, method("brew", "Homebrew", "No password needed. Update later with brew upgrade --cask codex.", brew, "formulae.brew.sh/cask/codex", label)),
        (Origin::Npm, method("npm", "npm", "The global npm package.", "npm install -g @openai/codex@latest", CODEX_DOCS, label)),
    ]
}

fn gh_methods(update: bool) -> Vec<(Origin, Method)> {
    let brew = if update { "brew upgrade gh" } else { "brew install gh" };
    vec![
        (Origin::Brew, method("brew", "Homebrew", "No password needed. Update later with brew upgrade gh.", brew, "formulae.brew.sh/formula/gh", if update { "Run update" } else { "Run install" })),
        (Origin::Script, method("pkg", "Official installer (.pkg)", "Opens the GitHub CLI releases page. Download the macOS .pkg and open it: macOS asks for your password there, not Studio.", "open https://github.com/cli/cli/releases/latest", "github.com/cli/cli/releases", "Open download page")),
    ]
}

fn git_methods() -> Vec<(Origin, Method)> {
    let note = "Opens Apple's installer for the Command Line Tools. Finish there, then check again.";
    vec![(Origin::Script, method("xcode", "Xcode Command Line Tools", note, "xcode-select --install", "Apple · developer.apple.com/xcode", "Open installer"))]
}

fn plugin_methods() -> Vec<(Origin, Method)> {
    let command = format!("claude plugin marketplace add {} && claude plugin install {} --scope project", repair::MARKETPLACE, repair::PLUGIN_ID);
    let note = "Claude Code adds the Giolabs marketplace and enables the plugin in this repository's .claude/settings.json.";
    vec![(Origin::Script, method("project", "Enable for this project", note, &command, "code.claude.com/docs/en/plugins/cli-reference", "Run install"))]
}

/// Keep the methods this Mac can use. An update keeps only the way the tool was installed.
fn usable(all: Vec<(Origin, Method)>, env: &Env) -> Vec<Method> {
    let fits = |origin: Origin| match (env.origin, origin) {
        (Some(installed), origin) => installed == origin,
        (None, Origin::Brew) => env.brew,
        (None, Origin::Npm) => env.npm,
        (None, Origin::Script) => true,
    };
    let mut methods: Vec<Method> = all.into_iter().filter(|(origin, _)| fits(*origin)).map(|(_, method)| method).collect();
    if let Some(first) = methods.first_mut() {
        first.recommended = true;
    }
    methods
}

fn summary(tool: Tool, env: &Env) -> String {
    let brew = if env.brew { "Studio found Homebrew on this Mac." } else { "Homebrew is not on this Mac, so it is not offered." };
    match (tool, env.origin) {
        (_, Some(Origin::Brew)) => "It was installed with Homebrew, so it updates the same way.".to_string(),
        (_, Some(Origin::Npm)) => "It was installed with npm, so it updates the same way.".to_string(),
        (_, Some(Origin::Script)) => "It was installed with its own installer, so it updates the same way.".to_string(),
        (Tool::Claude, None) => format!("Bots run on Claude Code by default. {brew}"),
        (Tool::Codex, None) => format!("A second runtime you can pick per bot. {brew}"),
        (Tool::Gh, None) => format!("Coding bots use gh to open pull requests. {brew}"),
        (Tool::Git, None) => "Bots work on branches and worktrees, and git comes with Apple's Command Line Tools.".to_string(),
        (Tool::Plugin, None) => "Gives bots on Claude Code the conclave skills. Nothing is committed: you will see the change in git status.".to_string(),
    }
}

/// The plan for `tool` on a Mac described by `env`.
pub fn plan(tool: Tool, env: &Env) -> Plan {
    let update = env.origin.is_some() && tool != Tool::Plugin;
    // git and the plugin have one method each, whatever is installed.
    let env = if tool == Tool::Plugin || tool == Tool::Git { Env { origin: None, ..*env } } else { *env };
    let all = match tool {
        Tool::Claude => claude_methods(update),
        Tool::Codex => codex_methods(update),
        Tool::Gh => gh_methods(update),
        Tool::Git => git_methods(),
        Tool::Plugin => plugin_methods(),
    };
    let verb = if update { "Update" } else { "Install" };
    Plan { tool: tool.id().to_string(), title: format!("{verb} {}", tool.name()), summary: summary(tool, &env), update, methods: usable(all, &env) }
}

/// The command of one method of a plan, looked up again on this side so the webview never
/// supplies a command line.
pub fn command_for(tool: Tool, method: &str) -> Result<String> {
    let plan = plan(tool, &env_for(tool));
    let found = plan.methods.into_iter().find(|m| m.id == method);
    found.map(|m| m.command).with_context(|| format!("{} has no method `{method}` on this Mac", tool.id()))
}

/// Start `command` in a shell, in its own process group, with stderr folded into stdout.
pub fn spawn(command: &str, cwd: Option<&Path>) -> Result<Child> {
    let mut cmd = runner::command(Path::new("/bin/sh"));
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    // No terminal and no stdin: a step that asks for a password fails instead of hanging.
    cmd.args(["-c", &format!("exec 2>&1\n{command}")]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    cmd.spawn().with_context(|| format!("cannot start `{command}`"))
}

/// Follow a started command to its end: every line goes to `on_line` and to the log file.
/// Returns whether it succeeded.
pub fn follow(child: &mut Child, command: &str, log: &Path, mut on_line: impl FnMut(&str)) -> Result<bool> {
    if let Some(dir) = log.parent() {
        std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(log).with_context(|| format!("cannot open {}", log.display()))?;
    writeln!(file, "$ {command}").with_context(|| format!("cannot write {}", log.display()))?;
    let stdout = child.stdout.take().context("the command has no output pipe")?;
    for line in BufReader::new(stdout).split(b'\n') {
        let bytes = line.context("cannot read the command's output")?;
        let text = String::from_utf8_lossy(&bytes);
        // A progress bar redraws one line with carriage returns: keep its last state.
        let shown = text.trim_end_matches('\r').rsplit('\r').next().unwrap_or_default();
        writeln!(file, "{shown}").with_context(|| format!("cannot write {}", log.display()))?;
        on_line(shown);
    }
    let status = child.wait().context("cannot wait for the command")?;
    writeln!(file, "[{status}]\n").with_context(|| format!("cannot write {}", log.display()))?;
    Ok(status.success())
}

/// Stop a running command and what it started.
pub fn stop(pid: u32) -> Result<()> {
    runner::signal_group(pid, "TERM")
}

/// Where install output is kept: `~/Library/Logs/Conclave Studio/install.log`.
pub fn log_path(home: &Path) -> PathBuf {
    home.join("Library").join("Logs").join("Conclave Studio").join("install.log")
}

/// `path` as one shell word.
pub fn quote(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\\''"))
}

/// The login command of a tool that has one, for Terminal.
pub fn login_command(tool: Tool) -> Result<&'static str> {
    match tool {
        Tool::Claude => Ok("claude auth login"),
        Tool::Codex => Ok("codex login"),
        Tool::Gh => Ok("gh auth login"),
        Tool::Git | Tool::Plugin => bail!("{} has no sign-in", tool.id()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(plan: &Plan) -> Vec<&str> {
        plan.methods.iter().map(|m| m.id.as_str()).collect()
    }

    #[test]
    fn origin_comes_from_the_real_path() {
        assert_eq!(origin_of("/opt/homebrew/Caskroom/codex/0.174.0/codex"), Origin::Brew);
        assert_eq!(origin_of("/usr/local/Cellar/gh/2.62.0/bin/gh"), Origin::Brew);
        assert_eq!(origin_of("/Users/po/.nvm/versions/node/v22/lib/node_modules/@openai/codex/bin/codex.js"), Origin::Npm);
        assert_eq!(origin_of("/Users/po/.local/share/claude/versions/2.1.341"), Origin::Script);
    }

    #[test]
    fn a_fresh_install_offers_what_the_mac_has_and_never_homebrew_itself() {
        let bare = plan(Tool::Gh, &Env::default());
        assert_eq!(ids(&bare), ["pkg"]);
        let with_brew = plan(Tool::Gh, &Env { brew: true, ..Env::default() });
        assert_eq!(ids(&with_brew), ["brew", "pkg"]);
        assert!(with_brew.methods[0].recommended && !with_brew.methods[1].recommended);
        assert_eq!(with_brew.methods[0].command, "brew install gh");
        let claude = plan(Tool::Claude, &Env { brew: true, npm: true, origin: None });
        assert_eq!(ids(&claude), ["script", "brew", "npm"]);
        assert_eq!(claude.methods[0].command, "curl -fsSL https://claude.ai/install.sh | bash");
    }

    #[test]
    fn an_update_goes_the_way_the_tool_was_installed() {
        let codex = plan(Tool::Codex, &Env { brew: true, npm: true, origin: Some(Origin::Brew) });
        assert!(codex.update);
        assert_eq!(codex.title, "Update Codex");
        assert_eq!(codex.methods.iter().map(|m| m.command.as_str()).collect::<Vec<_>>(), ["brew upgrade --cask codex"]);
        let npm = plan(Tool::Codex, &Env { brew: true, npm: true, origin: Some(Origin::Npm) });
        assert_eq!(npm.methods[0].command, "npm install -g @openai/codex@latest");
        let claude = plan(Tool::Claude, &Env { brew: false, npm: false, origin: Some(Origin::Script) });
        assert_eq!(claude.methods[0].command, "claude update");
    }

    #[test]
    fn no_command_uses_sudo_or_touches_a_shell_profile() {
        for tool in Tool::ALL {
            for origin in [None, Some(Origin::Brew), Some(Origin::Npm), Some(Origin::Script)] {
                for m in plan(tool, &Env { brew: true, npm: true, origin }).methods {
                    assert!(!m.command.contains("sudo") && !m.command.contains("zshrc") && !m.command.contains("Homebrew/install"), "{}", m.command);
                }
            }
        }
    }

    #[test]
    fn a_run_streams_both_outputs_and_keeps_a_log() {
        let dir = std::env::temp_dir().join(format!("conclave-install-{}", std::process::id()));
        let log = dir.join("logs").join("install.log");
        let command = "echo one; echo two >&2; printf 'a\\rb\\n'; exit 3";
        let mut child = spawn(command, None).unwrap();
        let mut lines = Vec::new();
        let ok = follow(&mut child, command, &log, |line| lines.push(line.to_string())).unwrap();
        assert!(!ok);
        assert_eq!(lines, ["one", "two", "b"]);
        let saved = std::fs::read_to_string(&log).unwrap();
        assert!(saved.starts_with("$ echo one") && saved.contains("\ntwo\n"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stopping_ends_the_command_and_its_children() {
        let mut child = spawn("sleep 30 & sleep 30", None).unwrap();
        stop(child.id()).unwrap();
        assert!(!child.wait().unwrap().success());
    }
}
