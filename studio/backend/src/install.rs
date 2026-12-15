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
    /// The `conclave` command in the PO's terminal: a link to Studio's own executable.
    Conclave,
    /// SDD frameworks the setup wizard can add to the open repository.
    OpenSpec,
    SpecKit,
    Gsd,
}

impl Tool {
    pub const ALL: [Tool; 9] = [Tool::Claude, Tool::Codex, Tool::Git, Tool::Gh, Tool::Plugin, Tool::Conclave, Tool::OpenSpec, Tool::SpecKit, Tool::Gsd];

    pub fn id(self) -> &'static str {
        match self {
            Tool::Claude => "claude",
            Tool::Codex => "codex",
            Tool::Git => "git",
            Tool::Gh => "gh",
            Tool::Plugin => "plugin",
            Tool::Conclave => "conclave",
            Tool::OpenSpec => "openspec",
            Tool::SpecKit => "spec-kit",
            Tool::Gsd => "gsd",
        }
    }

    /// The program on PATH that shows the tool is installed. GSD runs through npx and has none.
    fn program(self) -> Option<&'static str> {
        match self {
            Tool::SpecKit => Some("specify"),
            Tool::Gsd | Tool::Plugin => None,
            other => Some(other.id()),
        }
    }

    /// Whether its commands run inside the open repository.
    pub fn in_repo(self) -> bool {
        matches!(self, Tool::Plugin | Tool::OpenSpec | Tool::SpecKit | Tool::Gsd)
    }

    fn name(self) -> &'static str {
        match self {
            Tool::Claude => "Claude Code",
            Tool::Codex => "Codex",
            Tool::Git => "git",
            Tool::Gh => "GitHub CLI",
            Tool::Plugin => "the conclave plugin",
            Tool::Conclave => "the conclave command",
            Tool::OpenSpec => "OpenSpec",
            Tool::SpecKit => "GitHub Spec Kit",
            Tool::Gsd => "GSD",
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
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Env {
    pub brew: bool,
    pub npm: bool,
    /// uv, the Python tool runner Spec Kit installs with.
    pub uv: bool,
    /// Set when the tool is installed: the plan is then an update.
    pub origin: Option<Origin>,
    /// Studio's own executable, which answers as `conclave` when started under that name.
    pub exe: Option<PathBuf>,
    /// Whether `~/.local/bin` is on the PO's PATH.
    pub local_bin_on_path: bool,
}

/// The folder the link goes in: in the PO's home, so no password is needed.
pub const LOCAL_BIN: &str = "$HOME/.local/bin";

/// Whether this process was started as `conclave` (through the link) and not as Studio.
pub fn invoked_as_conclave(argv0: &str) -> bool {
    Path::new(argv0).file_name().is_some_and(|name| name == "conclave")
}

fn on_path(dir: &Path) -> bool {
    let path = runner::search_path().or_else(|| std::env::var("PATH").ok()).unwrap_or_default();
    std::env::split_paths(&path).any(|entry| entry == dir)
}

fn find(program: &str) -> Option<PathBuf> {
    let path = runner::search_path().or_else(|| std::env::var("PATH").ok())?;
    std::env::split_paths(&path).map(|dir| dir.join(program)).find(|file| file.is_file())
}

/// Look at this Mac for `tool`.
pub fn env_for(tool: Tool) -> Env {
    let origin = tool.program().and_then(find).and_then(|path| std::fs::canonicalize(path).ok()).map(|real| origin_of(&real.to_string_lossy()));
    let local_bin = std::env::var_os("HOME").map(|home| Path::new(&home).join(".local").join("bin"));
    Env { brew: find("brew").is_some(), npm: find("npm").is_some(), uv: find("uv").is_some(), origin, exe: std::env::current_exe().ok(), local_bin_on_path: local_bin.is_some_and(|dir| on_path(&dir)) }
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
    // Updating a marketplace that is already there applies its `renames` map, which moves the
    // old plugin id to the new one. Adding it again from the new repository would be refused.
    let command = format!(
        "{{ claude plugin marketplace update {name} || claude plugin marketplace add {repo}; }} && claude plugin install {id} --scope project",
        name = repair::MARKETPLACE_NAME,
        repo = repair::MARKETPLACE,
        id = repair::PLUGIN_ID
    );
    let note = "Claude Code updates the Giolabs marketplace (or adds it), renames the plugin if it still has its old name, and enables it in this repository's .claude/settings.json.";
    vec![(Origin::Script, method("project", "Enable for this project", note, &command, "code.claude.com/docs/en/plugins/cli-reference", "Run install"))]
}

/// A link named `conclave` to Studio's executable. Nothing is copied, so the command is
/// always the version of the installed app.
fn conclave_methods(env: &Env) -> Vec<(Origin, Method)> {
    let Some(exe) = &env.exe else { return vec![] };
    let command = format!("mkdir -p \"{LOCAL_BIN}\" && ln -sfn {} \"{LOCAL_BIN}/conclave\"", quote(exe));
    let note = if env.local_bin_on_path {
        "Links ~/.local/bin/conclave to the command built into Studio. No password needed. Remove the link to undo it."
    } else {
        "Links ~/.local/bin/conclave to the command built into Studio. ~/.local/bin is not on your PATH yet: add it in your shell profile yourself with export PATH=\"$HOME/.local/bin:$PATH\". Studio never edits that file."
    };
    vec![(Origin::Script, method("link", "Link in ~/.local/bin", note, &command, "Conclave Studio, this app", "Add to PATH"))]
}

const OPENSPEC_DOCS: &str = "github.com/Fission-AI/OpenSpec · docs/installation.md";
const SPEC_KIT_DOCS: &str = "github.github.com/spec-kit/installation.html";
const GSD_DOCS: &str = "github.com/open-gsd/gsd-core";
const OPENSPEC_ARGS: &str = "init --tools claude,codex";
const SPECIFY_INIT: &str = "init --here --force --non-interactive --integration claude";

/// Install an SDD framework (unless it is there already) and set the open repository up for
/// it, with the framework's own commands. Nothing is offered that this Mac cannot run: Studio
/// never installs Node.js, Python or uv.
fn framework_methods(tool: Tool, env: &Env) -> Vec<Method> {
    let label = "Install and set up";
    let installed = env.origin.is_some();
    let mut methods = match tool {
        Tool::OpenSpec if installed => vec![method("init", "Set up this repository", "OpenSpec is already installed.", &format!("openspec {OPENSPEC_ARGS}"), OPENSPEC_DOCS, "Set up")],
        Tool::OpenSpec => {
            let binary = format!("curl -fsSL https://raw.githubusercontent.com/Fission-AI/OpenSpec/main/scripts/binary/install.sh | sh && \"$HOME/.local/bin/openspec\" {OPENSPEC_ARGS}");
            let mut list = vec![method("binary", "Standalone binary", "No Node.js needed. Installs to ~/.local/bin and checks the download against the release's SHA256SUMS.", &binary, OPENSPEC_DOCS, label)];
            if env.npm {
                list.push(method("npm", "npm", "The global npm package. Needs Node.js 22.20 or newer.", &format!("npm install -g @fission-ai/openspec@latest && openspec {OPENSPEC_ARGS}"), OPENSPEC_DOCS, label));
            }
            list
        }
        Tool::SpecKit if installed => vec![method("init", "Set up this repository", "Spec Kit is already installed.", &format!("specify {SPECIFY_INIT}"), SPEC_KIT_DOCS, "Set up")],
        Tool::SpecKit if env.uv => {
            let command = format!("uv tool install specify-cli && \"$(uv tool dir --bin)/specify\" {SPECIFY_INIT}");
            vec![method("uv", "uv", "Installs the specify command with uv. Needs Python 3.11 or newer.", &command, SPEC_KIT_DOCS, label)]
        }
        Tool::Gsd if env.npm => vec![method("npx", "npx", "Adds the GSD commands for Claude Code to this repository only.", "npx -y @opengsd/gsd-core@latest --claude --local", GSD_DOCS, label)],
        _ => vec![],
    };
    if let Some(first) = methods.first_mut() {
        first.recommended = true;
    }
    methods
}

fn framework_plan(tool: Tool, env: &Env) -> Plan {
    let title = format!("Set up {}", tool.name());
    Plan { tool: tool.id().to_string(), title, summary: framework_summary(tool, env), update: false, methods: framework_methods(tool, env) }
}

fn framework_summary(tool: Tool, env: &Env) -> String {
    match tool {
        Tool::SpecKit if env.origin.is_none() && !env.uv => "Spec Kit needs Python 3.11 or newer and uv, and uv is not on this Mac. Install uv from docs.astral.sh/uv, then check again.".to_string(),
        Tool::Gsd if !env.npm => "GSD installs with npx, and Node.js is not on this Mac. Install Node.js from nodejs.org, then check again.".to_string(),
        _ => "Installs the framework's command, then runs its own setup in this repository. Nothing is committed: you will see the new files in git status.".to_string(),
    }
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
        (Tool::Conclave, None) => "Optional. Lets you run conclave in your own terminal, and gives the Claude Code plugin the same version Studio uses.".to_string(),
        (Tool::OpenSpec | Tool::SpecKit | Tool::Gsd, _) => framework_summary(tool, env),
        (Tool::Plugin, None) => "Gives bots on Claude Code the conclave skills. Nothing is committed: you will see the change in git status.".to_string(),
    }
}

/// The plan for `tool` on a Mac described by `env`.
pub fn plan(tool: Tool, env: &Env) -> Plan {
    let single = matches!(tool, Tool::Plugin | Tool::Git | Tool::Conclave);
    let update = env.origin.is_some() && !single;
    // These have one method each, whatever is installed.
    let env = if single { Env { origin: None, ..env.clone() } } else { env.clone() };
    let all = match tool {
        Tool::Claude => claude_methods(update),
        Tool::Codex => codex_methods(update),
        Tool::Gh => gh_methods(update),
        Tool::Git => git_methods(),
        Tool::Plugin => plugin_methods(),
        Tool::Conclave => conclave_methods(&env),
        Tool::OpenSpec | Tool::SpecKit | Tool::Gsd => return framework_plan(tool, &env),
    };
    let title = match (tool, update) {
        (Tool::Conclave, _) => "Add conclave to your PATH".to_string(),
        (_, true) => format!("Update {}", tool.name()),
        (_, false) => format!("Install {}", tool.name()),
    };
    Plan { tool: tool.id().to_string(), title, summary: summary(tool, &env), update, methods: usable(all, &env) }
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
        Tool::Git | Tool::Plugin | Tool::Conclave | Tool::OpenSpec | Tool::SpecKit | Tool::Gsd => bail!("{} has no sign-in", tool.id()),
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
        let claude = plan(Tool::Claude, &Env { brew: true, npm: true, ..Env::default() });
        assert_eq!(ids(&claude), ["script", "brew", "npm"]);
        assert_eq!(claude.methods[0].command, "curl -fsSL https://claude.ai/install.sh | bash");
    }

    #[test]
    fn an_update_goes_the_way_the_tool_was_installed() {
        let codex = plan(Tool::Codex, &Env { brew: true, npm: true, origin: Some(Origin::Brew), ..Env::default() });
        assert!(codex.update);
        assert_eq!(codex.title, "Update Codex");
        assert_eq!(codex.methods.iter().map(|m| m.command.as_str()).collect::<Vec<_>>(), ["brew upgrade --cask codex"]);
        let npm = plan(Tool::Codex, &Env { brew: true, npm: true, origin: Some(Origin::Npm), ..Env::default() });
        assert_eq!(npm.methods[0].command, "npm install -g @openai/codex@latest");
        let claude = plan(Tool::Claude, &Env { origin: Some(Origin::Script), ..Env::default() });
        assert_eq!(claude.methods[0].command, "claude update");
    }

    #[test]
    fn no_command_uses_sudo_or_touches_a_shell_profile() {
        for tool in Tool::ALL {
            for origin in [None, Some(Origin::Brew), Some(Origin::Npm), Some(Origin::Script)] {
                for m in plan(tool, &Env { brew: true, npm: true, uv: true, origin, exe: Some("/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio".into()), local_bin_on_path: false }).methods {
                    assert!(!m.command.contains("sudo") && !m.command.contains("zshrc") && !m.command.contains("Homebrew/install"), "{}", m.command);
                }
            }
        }
    }

    #[test]
    fn the_conclave_command_is_a_link_to_studio_itself() {
        let exe = PathBuf::from("/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio");
        let linked = plan(Tool::Conclave, &Env { exe: Some(exe.clone()), local_bin_on_path: true, ..Env::default() });
        assert_eq!(linked.title, "Add conclave to your PATH");
        assert_eq!(linked.methods[0].command, "mkdir -p \"$HOME/.local/bin\" && ln -sfn '/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio' \"$HOME/.local/bin/conclave\"");
        assert!(!linked.methods[0].note.contains("shell profile"));
        let off_path = plan(Tool::Conclave, &Env { exe: Some(exe), ..Env::default() });
        assert!(off_path.methods[0].note.contains("Studio never edits that file"));
        assert!(plan(Tool::Conclave, &Env::default()).methods.is_empty(), "no executable, no link");
        assert!(invoked_as_conclave("conclave") && invoked_as_conclave("/Users/po/.local/bin/conclave"));
        assert!(!invoked_as_conclave("/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio"));
    }

    #[test]
    fn the_link_runs_and_points_at_the_executable() {
        let home = std::env::temp_dir().join(format!("conclave-link-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let exe = home.join("Conclave Studio's app");
        std::fs::write(&exe, "").unwrap();
        let command = plan(Tool::Conclave, &Env { exe: Some(exe.clone()), ..Env::default() }).methods.remove(0).command;
        let mut child = spawn(&format!("HOME={}\n{command}", quote(&home)), None).unwrap();
        assert!(follow(&mut child, &command, &home.join("log"), |_| {}).unwrap());
        assert_eq!(std::fs::read_link(home.join(".local/bin/conclave")).unwrap(), exe);
        std::fs::remove_dir_all(&home).unwrap();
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

    #[test]
    fn a_framework_is_installed_with_its_own_commands_and_set_up_in_the_repo() {
        let bare = plan(Tool::OpenSpec, &Env::default());
        assert_eq!((bare.title.as_str(), ids(&bare)), ("Set up OpenSpec", vec!["binary"]));
        assert!(bare.methods[0].command.ends_with("&& \"$HOME/.local/bin/openspec\" init --tools claude,codex"), "{}", bare.methods[0].command);
        assert_eq!(ids(&plan(Tool::OpenSpec, &Env { npm: true, ..Env::default() })), ["binary", "npm"]);
        let there = plan(Tool::OpenSpec, &Env { origin: Some(Origin::Script), ..Env::default() });
        assert_eq!(there.methods[0].command, "openspec init --tools claude,codex");

        let no_uv = plan(Tool::SpecKit, &Env::default());
        assert!(no_uv.methods.is_empty() && no_uv.summary.contains("uv is not on this Mac"));
        let uv = plan(Tool::SpecKit, &Env { uv: true, ..Env::default() });
        assert!(uv.methods[0].command.starts_with("uv tool install specify-cli && "), "{}", uv.methods[0].command);
        assert!(plan(Tool::Gsd, &Env::default()).methods.is_empty());
        assert_eq!(plan(Tool::Gsd, &Env { npm: true, ..Env::default() }).methods[0].command, "npx -y @opengsd/gsd-core@latest --claude --local");
        assert!(Tool::OpenSpec.in_repo() && Tool::Plugin.in_repo() && !Tool::Gh.in_repo());
    }
}
