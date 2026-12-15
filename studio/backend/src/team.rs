//! Bot definitions (SPEC-0004, question 3): one committed file per bot in
//! `.conclave/team/<role>.md`, with the role's runtime, model and tools in the frontmatter and
//! its instructions in the body. A missing file means the built-in default for that role.
//!
//! Studio renders a definition into `--agents` for Claude Code and into the thread's developer
//! instructions for Codex. Every run denies `conclave accept` (BR-1, R-0003-5).

use crate::bridge;
use crate::models;
use crate::route::{self, Handle, Profile};
use crate::pipeline::Role;
use anyhow::{Context, Result};
use conclave::doc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// The six bots, in the order the sidebar shows them.
pub const BOTS: [Role; 6] = [Role::Pm, Role::TechLead, Role::Backend, Role::Frontend, Role::Designer, Role::Qa];

/// Claude Code deny rule that keeps every bot from accepting a document (BR-1).
pub const DENY_ACCEPT: &str = "Bash(conclave accept *)";

/// Which agent CLI runs the bot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Runtime {
    /// `claude -p` in stream-json mode, the default for every bot (SPEC-0004, question 4).
    #[default]
    Claude,
    /// `codex app-server` over stdio.
    Codex,
}

impl Runtime {
    pub fn program(self) -> &'static str {
        match self {
            Runtime::Claude => "claude",
            Runtime::Codex => "codex",
        }
    }
}

/// One bot as the PO configured it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BotDef {
    pub role: Role,
    pub description: String,
    pub runtime: Runtime,
    /// Model name for the runtime; `None` uses the runtime's default.
    pub model: Option<String>,
    /// Effort level (`low` to `max`, see [`crate::models::EFFORTS`]); `None` uses the runtime's default.
    #[serde(default)]
    pub effort: Option<String>,
    /// Claude Code tool names the bot may use; empty means the runtime's default set.
    pub tools: Vec<String>,
    /// Action kinds the bot takes, optionally per area: `implement:api` (ADR-0005).
    #[serde(default)]
    pub handles: Vec<String>,
    /// Globs of repo paths the bot owns: `src/api/**`.
    #[serde(default)]
    pub owns: Vec<String>,
    /// Markdown body: what the bot does and how.
    pub instructions: String,
    /// Repo-relative path of the definition file.
    pub path: String,
    /// False while the role still uses the built-in default (no file yet).
    pub customized: bool,
}

/// `tech_lead` → `tech-lead`: the file name and the Claude agent name.
pub fn slug(role: Role) -> String {
    key(role).replace('_', "-")
}

/// The role as it is serialized (`tech_lead`).
pub fn key(role: Role) -> String {
    match role {
        Role::Po => "po",
        Role::Pm => "pm",
        Role::TechLead => "tech_lead",
        Role::Backend => "backend",
        Role::Frontend => "frontend",
        Role::Designer => "designer",
        Role::Qa => "qa",
    }
    .to_string()
}

pub fn team_dir(root: &Path) -> PathBuf {
    root.join(".conclave").join("team")
}

fn rel_path(role: Role) -> String {
    format!(".conclave/team/{}.md", slug(role))
}

/// The built-in definition of a role, on the Balanced template.
pub fn default_def(role: Role) -> BotDef {
    let (description, body) = defaults(role);
    let (model, effort) = models::template_choice(models::Template::Balanced, role);
    BotDef {
        role,
        description: description.to_string(),
        runtime: Runtime::Claude,
        model: Some(model.into()),
        effort: Some(effort.into()),
        tools: vec![],
        handles: route::default_handles(role).iter().map(ToString::to_string).collect(),
        owns: vec![],
        instructions: body.to_string(),
        path: rel_path(role),
        customized: false,
    }
}

fn defaults(role: Role) -> (&'static str, &'static str) {
    match role {
        Role::Pm => ("Turns the PO's ideas into idea documents with a clear problem and outcome.", "# PM\n\nWrite the PO's idea as an idea document with `conclave new idea`.\n\n- State the problem, the users and the outcome.\n- What you can't settle becomes an open question for the PO.\n- You propose. You never mark a document ready.\n"),
        Role::TechLead => ("Authors ADRs and specs, reviews pull requests against accepted decisions.", "# Tech Lead\n\nYou author ADRs and specs with `conclave new adr` and `conclave new spec`.\n\n- Every claim carries an evidence tag: verified or assumed.\n- Every ADR ends with MUST rules and a Verify command.\n- What the evidence cannot settle becomes a grey zone for the PO.\n- You propose. You never write `status: accepted`.\n"),
        Role::Backend => ("Implements backend tasks from ready specs, one branch and one PR per task.", "# Backend\n\nImplement the task you are given, in this worktree only.\n\n- Run `conclave context <files>` before you edit and follow the rules it lists.\n- Run the task's verify command before you finish.\n- One task, one branch, one PR.\n"),
        Role::Frontend => ("Implements frontend tasks from ready specs, one branch and one PR per task.", "# Frontend\n\nImplement the task you are given, in this worktree only.\n\n- Run `conclave context <files>` before you edit and follow the rules it lists.\n- Run the task's verify command before you finish.\n- One task, one branch, one PR.\n"),
        Role::Designer => ("Implements design tasks: tokens, components and screens from the design file.", "# Designer\n\nImplement the design task you are given, in this worktree only.\n\n- Keep tokens and components consistent with the design file.\n- Run the task's verify command before you finish.\n"),
        Role::Qa => ("Reviews pull requests against the spec and runs `conclave check`.", "# QA\n\nReview the pull request for the task you are given.\n\n- Run `conclave check <ID>` and the task's verify command.\n- Request changes with a note when a requirement or rule is not met.\n"),
        Role::Po => ("The human product owner.", ""),
    }
}

/// Read one bot's definition, or its default when the file does not exist.
pub fn load(root: &Path, role: Role) -> Result<BotDef> {
    let path = root.join(rel_path(role));
    let raw = match std::fs::read_to_string(&path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(default_def(role)),
        Err(e) => return Err(e).with_context(|| format!("read {}", path.display())),
    };
    Ok(parse(role, &raw))
}

/// Every bot, in sidebar order.
pub fn load_all(root: &Path) -> Result<Vec<BotDef>> {
    BOTS.iter().map(|r| load(root, *r)).collect()
}

fn parse(role: Role, raw: &str) -> BotDef {
    let d = doc::parse(&rel_path(role), raw);
    let base = default_def(role);
    let field = |k: &str| d.fm(k).map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
    let runtime = match field("runtime").as_deref() {
        Some("codex") => Runtime::Codex,
        _ => Runtime::Claude,
    };
    let list = |k: &str| field(k).map(|t| t.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect::<Vec<_>>());
    let tools = list("tools").unwrap_or_default();
    BotDef {
        description: field("description").unwrap_or(base.description),
        runtime,
        model: field("model"),
        effort: field("effort"),
        tools,
        handles: list("handles").unwrap_or(base.handles),
        owns: list("owns").unwrap_or_default(),
        instructions: doc::split_frontmatter(raw).1.trim_start_matches('\n').to_string(),
        customized: true,
        ..base
    }
}

/// The file content for a definition.
pub fn render(def: &BotDef) -> String {
    let runtime = match def.runtime {
        Runtime::Claude => "claude",
        Runtime::Codex => "codex",
    };
    let mut fm = vec![format!("role: {}", key(def.role)), format!("description: {}", yaml_str(&def.description)), format!("runtime: {runtime}  # claude | codex")];
    if let Some(model) = &def.model {
        fm.push(format!("model: {}", yaml_str(model)));
    }
    if let Some(effort) = &def.effort {
        fm.push(format!("effort: {effort}  # low | medium | high | xhigh | max"));
    }
    for (key, values) in [("tools", &def.tools), ("handles", &def.handles), ("owns", &def.owns)] {
        if !values.is_empty() {
            fm.push(format!("{key}: {}", yaml_str(&values.join(", "))));
        }
    }
    format!("---\n{}\n---\n{}", fm.join("\n"), def.instructions)
}

fn yaml_str(s: &str) -> String {
    serde_json::to_string(s.trim()).expect("a string always serializes")
}

/// What the bot takes and owns, for routing. Fails on a handle that is not in the catalog or
/// an area the repo doesn't define, and on an `owns` entry that is not a glob.
pub fn profile(def: &BotDef, areas: &[String]) -> Result<Profile> {
    let handles = def.handles.iter().map(|h| Handle::parse(h)).collect::<Result<Vec<_>>>().with_context(|| format!("handles of {}", def.path))?;
    if let Some(h) = handles.iter().find(|h| h.area.as_ref().is_some_and(|a| !areas.contains(a))) {
        anyhow::bail!("{}: `{h}` names an area this repo doesn't define (areas: {})", def.path, areas.join(", "));
    }
    for glob in &def.owns {
        globset::Glob::new(glob).with_context(|| format!("{}: `{glob}` in owns is not a glob", def.path))?;
    }
    Ok(Profile { role: def.role, handles, owns: def.owns.clone() })
}

/// Write a definition to `.conclave/team/<role>.md`. The file is meant to be committed.
pub fn save(root: &Path, def: &BotDef) -> Result<BotDef> {
    let dir = team_dir(root);
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    let path = root.join(rel_path(def.role));
    std::fs::write(&path, render(def)).with_context(|| format!("write {}", path.display()))?;
    load(root, def.role)
}

/// Arguments that make a `claude -p` run take on the bot: the role as the session's agent,
/// its tools, model and effort, and the deny rule for `conclave accept`. The agent is also told
/// to propose its next steps through the bridge's `next` tool (ADR-0005).
pub fn claude_args(def: &BotDef) -> Vec<String> {
    let name = slug(def.role);
    let prompt = format!("{}{}", def.instructions.trim_end(), bridge::NEXT_HINT);
    let mut agent = json!({"description": def.description, "prompt": prompt});
    if !def.tools.is_empty() {
        let mut tools = def.tools.clone();
        tools.push(bridge::NEXT_TOOL.into());
        agent["tools"] = json!(tools);
    }
    let mut args = vec!["--agents".into(), json!({ name.clone(): agent }).to_string(), "--agent".into(), name, "--disallowedTools".into(), DENY_ACCEPT.into()];
    if let Some(model) = &def.model {
        args.extend(["--model".into(), model.clone()]);
    }
    if let Some(effort) = &def.effort {
        args.extend(["--effort".into(), effort.clone()]);
    }
    args
}

/// `turn/start` overrides for a Codex run: the bot's model and effort.
pub fn codex_turn_params(def: &BotDef) -> Value {
    let mut params = json!({});
    if let Some(model) = &def.model {
        params["model"] = json!(model);
    }
    if let Some(effort) = &def.effort {
        params["effort"] = json!(effort);
    }
    params
}

/// `thread/start` params for a Codex run of the bot in `cwd`. Approvals go to the PO.
pub fn codex_thread_params(def: &BotDef, cwd: &str) -> Value {
    let mut params = json!({
        "cwd": cwd,
        "developerInstructions": def.instructions,
        "approvalPolicy": "on-request",
        "sandbox": "workspace-write",
    });
    if let Some(model) = &def.model {
        params["model"] = json!(model);
    }
    params
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_uses_the_default_on_claude() {
        let dir = std::env::temp_dir().join(format!("team-default-{}", std::process::id()));
        let def = load(&dir, Role::TechLead).unwrap();
        assert_eq!(def.runtime, Runtime::Claude);
        assert!(!def.customized);
        assert_eq!(def.path, ".conclave/team/tech-lead.md");
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!("team-save-{}", std::process::id()));
        let mut def = default_def(Role::Backend);
        def.runtime = Runtime::Codex;
        def.model = Some("gpt-5-codex".into());
        def.effort = Some("low".into());
        def.tools = vec!["Read".into(), "Edit".into()];
        def.description = "Backend: \"API\" work".into();
        let saved = save(&dir, &def).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(saved.customized);
        assert_eq!(saved.runtime, Runtime::Codex);
        assert_eq!(saved.model.as_deref(), Some("gpt-5-codex"));
        assert_eq!(saved.effort.as_deref(), Some("low"));
        assert_eq!(saved.tools, vec!["Read", "Edit"]);
        assert_eq!(saved.description, def.description);
        assert_eq!(saved.instructions, def.instructions);
    }

    #[test]
    fn claude_args_run_the_role_as_the_agent_and_deny_accept() {
        let mut def = default_def(Role::TechLead);
        def.model = Some("opus".into());
        def.effort = Some("xhigh".into());
        let args = claude_args(&def);
        let agents: Value = serde_json::from_str(&args[1]).unwrap();
        assert!(agents["tech-lead"]["prompt"].as_str().unwrap().starts_with("# Tech Lead"));
        assert_eq!(args[2..4], ["--agent", "tech-lead"]);
        assert_eq!(args[4..6], ["--disallowedTools", DENY_ACCEPT]);
        assert_eq!(args[6..], ["--model", "opus", "--effort", "xhigh"]);
    }

    #[test]
    fn claude_args_offer_the_next_tool() {
        let mut def = default_def(Role::Qa);
        def.tools = vec!["Read".into()];
        let agents: Value = serde_json::from_str(&claude_args(&def)[1]).unwrap();
        assert_eq!(agents["qa"]["tools"], json!(["Read", bridge::NEXT_TOOL]));
        assert!(agents["qa"]["prompt"].as_str().unwrap().contains("`next` tool"));
    }

    #[test]
    fn profile_checks_handles_areas_and_globs() {
        let areas = vec!["api".to_string(), "web".to_string()];
        let mut def = default_def(Role::Frontend);
        def.owns = vec!["web/**".into()];
        assert_eq!(profile(&def, &areas).unwrap().handles, route::default_handles(Role::Frontend));
        def.handles = vec!["implement:mobile".into()];
        assert!(profile(&def, &areas).unwrap_err().to_string().contains("doesn't define"));
        def.handles = vec!["ship".into()];
        assert!(profile(&def, &areas).is_err());
        def.handles = vec![];
        def.owns = vec!["web/[".into()];
        assert!(profile(&def, &areas).is_err());
    }

    #[test]
    fn handles_and_owns_round_trip() {
        let dir = std::env::temp_dir().join(format!("team-handles-{}", std::process::id()));
        let mut def = default_def(Role::Backend);
        def.owns = vec!["src/api/**".into(), "migrations/**".into()];
        let saved = save(&dir, &def).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(saved.handles, ["implement:api", "implement:db", "implement:infra"]);
        assert_eq!(saved.owns, def.owns);
    }

    #[test]
    fn codex_params_carry_instructions_and_ask_for_approvals() {
        let p = codex_thread_params(&default_def(Role::Qa), "/wt");
        assert_eq!(p["cwd"], "/wt");
        assert_eq!(p["approvalPolicy"], "on-request");
        assert!(p["developerInstructions"].as_str().unwrap().starts_with("# QA"));
    }
}
