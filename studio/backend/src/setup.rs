//! Setup check (ADR-0003, question 3): Studio has no sign-in of its own. Bots use the login
//! already in the user's `claude` and `codex` CLIs, so the setup screen only reports whether
//! each CLI is installed and signed in, and what to run when it is not.

use crate::runner;
use crate::team::Runtime;
use serde::Serialize;
use serde_json::Value;
use anyhow::{Context, Result, bail};
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

/// What the setup screen shows for one runtime.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RuntimeCheck {
    pub runtime: Runtime,
    pub installed: bool,
    /// The first line of `--version`.
    pub version: Option<String>,
    pub logged_in: bool,
    /// Why it is not ready, in the CLI's own words when it gave any.
    pub detail: Option<String>,
    /// The command that fixes it, for the user to run in their terminal.
    pub fix: Option<String>,
}

impl RuntimeCheck {
    pub fn ready(&self) -> bool {
        self.installed && self.logged_in
    }
}

fn install_command(runtime: Runtime) -> &'static str {
    match runtime {
        Runtime::Claude => "curl -fsSL https://claude.ai/install.sh | bash",
        Runtime::Codex => "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
    }
}

fn login_command(runtime: Runtime) -> &'static str {
    match runtime {
        Runtime::Claude => "claude auth login",
        Runtime::Codex => "codex login",
    }
}

fn status_args(runtime: Runtime) -> &'static [&'static str] {
    match runtime {
        Runtime::Claude => &["auth", "status"],
        Runtime::Codex => &["login", "status"],
    }
}

fn run(program: &Path, args: &[&str]) -> std::io::Result<Output> {
    runner::command(program).args(args).stdin(Stdio::null()).output()
}

fn first_line(bytes: &[u8]) -> Option<String> {
    String::from_utf8_lossy(bytes).lines().map(str::trim).find(|l| !l.is_empty()).map(str::to_string)
}

/// `claude auth status` prints JSON with `loggedIn`; `codex login status` only sets the exit code.
fn logged_in(runtime: Runtime, out: &Output) -> bool {
    let json = serde_json::from_slice::<Value>(&out.stdout).ok();
    match (runtime, json.as_ref().and_then(|v| v["loggedIn"].as_bool())) {
        (Runtime::Claude, Some(flag)) => flag,
        _ => out.status.success(),
    }
}

/// Check the CLI at `program` (a name looked up on the PATH, or a path).
pub fn check_program(runtime: Runtime, program: &Path) -> RuntimeCheck {
    let name = runtime.program();
    let missing = |detail: String| RuntimeCheck { runtime, installed: false, version: None, logged_in: false, detail: Some(detail), fix: Some(install_command(runtime).to_string()) };
    let version = match run(program, &["--version"]) {
        Ok(out) => first_line(&out.stdout),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return missing(format!("{name} CLI not found")),
        Err(e) => return missing(format!("cannot run {name}: {e}")),
    };
    let (ok, said) = match run(program, status_args(runtime)) {
        Ok(out) => (logged_in(runtime, &out), first_line(&out.stderr).or_else(|| first_line(&out.stdout))),
        Err(e) => (false, Some(format!("cannot run {name}: {e}"))),
    };
    let detail = if ok { None } else { Some(said.filter(|s| !s.starts_with('{')).unwrap_or_else(|| "Not logged in".to_string())) };
    RuntimeCheck { runtime, installed: true, version, logged_in: ok, detail, fix: (!ok).then(|| login_command(runtime).to_string()) }
}

/// Both runtimes, as the user's shell finds them.
pub fn check_all() -> Vec<RuntimeCheck> {
    [Runtime::Claude, Runtime::Codex].into_iter().map(|r| check_program(r, Path::new(r.program()))).collect()
}

/// A double-clickable script that runs `command` in the user's login shell. Terminal opens
/// `.command` files, so the CLI's own login runs there and Studio never sees a credential.
pub fn write_script(dir: &Path, name: &str, command: &str) -> Result<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join(format!("conclave-studio-{name}.command"));
    let script = format!("#!/bin/zsh -l\n{command}\necho\necho 'Done. Go back to Conclave Studio and check again.'\n");
    std::fs::write(&path, script).with_context(|| format!("cannot write {}", path.display()))?;
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).with_context(|| format!("cannot make {} executable", path.display()))?;
    Ok(path)
}

pub fn write_fix_script(dir: &Path, runtime: Runtime, command: &str) -> Result<PathBuf> {
    write_script(dir, runtime.program(), command)
}

/// Open Terminal on `command`, for the PO to run and answer there.
pub fn open_in_terminal(name: &str, command: &str) -> Result<()> {
    if !cfg!(target_os = "macos") {
        bail!("Studio opens Terminal only on macOS; run `{command}` in your terminal");
    }
    let script = write_script(&std::env::temp_dir(), name, command)?;
    let status = runner::command(Path::new("open")).arg(&script).status().context("could not run `open`")?;
    if !status.success() {
        bail!("`open {}` failed; run `{command}` in your terminal", script.display());
    }
    Ok(())
}

/// Open Terminal on what fixes `runtime`: its install command, or its own login. Returns the
/// command it ran, or `None` when the runtime is already ready.
pub fn fix_in_terminal(runtime: Runtime) -> Result<Option<String>> {
    let Some(command) = check_program(runtime, Path::new(runtime.program())).fix else { return Ok(None) };
    open_in_terminal(runtime.program(), &command)?;
    Ok(Some(command))
}
