//! Permission bridge for Claude Code runs (ADR-0003 R-0003-8; SPEC-0004, PO decision 2026-12-10).
//!
//! `claude -p` can't show a permission prompt, so each run gets `--permission-prompt-tool`
//! pointing at a one-tool MCP server: Studio's own executable started as
//! `conclave-studio permission-bridge <socket>`. When Claude needs a permission, that server
//! asks Studio over a Unix domain socket under `.conclave/studio/` and waits for the PO.
//! No TCP anywhere: MCP runs over the server's stdio, Studio over the socket.
//!
//! The same server has a second tool, `next` (ADR-0005): the bot proposes up to three typed
//! next actions at the end of its turn. They go to a file next to the socket, which Studio
//! reads when the turn completes.

use crate::logs;
use crate::pipeline::Role;
use crate::route::{Action, ActionKind};
use crate::pipeline::log::studio_dir;
use crate::team;
use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};

/// Argument that turns Studio's executable into the bridge.
pub const SUBCOMMAND: &str = "permission-bridge";
/// The tool name Claude Code is given: `mcp__<server>__<tool>`.
pub const PROMPT_TOOL: &str = "mcp__conclave__approve";
const SERVER: &str = "conclave";
const TOOL: &str = "approve";
/// The tool bots call to propose their next steps, as Claude Code names it.
pub const NEXT_TOOL: &str = "mcp__conclave__next";
const NEXT: &str = "next";
/// At most this many proposals per turn.
pub const MAX_NEXT: usize = 3;
/// What every Claude Code bot is told about the `next` tool.
pub const NEXT_HINT: &str = "\n\n## Next steps\n\nBefore you end your turn, call the `next` tool of the `conclave` MCP server with up to three next steps for the team. Use the action kind that fits (`write_spec`, `implement`, `review`…), the document or task id as `artifact`, the area when you know it, and one line of why. Studio decides which bot runs each one.";
/// macOS limits a socket path to 104 bytes including the terminating NUL.
const MAX_SOCKET_PATH: usize = 103;
const MCP_FALLBACK_VERSION: &str = "2025-06-18";

/// The socket for one bot's runs: `.conclave/studio/bridge-<role>.sock`.
pub fn socket_path(root: &Path, role: Role) -> Result<PathBuf> {
    let path = studio_dir(root)?.join(format!("bridge-{}.sock", team::key(role)));
    if path.as_os_str().len() > MAX_SOCKET_PATH {
        bail!("the repo path is too long for a permission socket ({} > {MAX_SOCKET_PATH} bytes): {}", path.as_os_str().len(), path.display());
    }
    Ok(path)
}

/// Arguments that route a Claude run's permission prompts through the bridge.
pub fn claude_args(exe: &Path, socket: &Path) -> Vec<String> {
    let server = json!({"command": exe, "args": [SUBCOMMAND, socket]});
    let config = json!({"mcpServers": { SERVER: server }});
    vec!["--mcp-config".into(), config.to_string(), "--permission-prompt-tool".into(), PROMPT_TOOL.into(), "--allowedTools".into(), NEXT_TOOL.into()]
}

/// Where the bot's proposals wait for Studio: `bridge-<role>.next.json` next to the socket.
pub fn next_path(socket: &Path) -> PathBuf {
    socket.with_extension("next.json")
}

/// Read and remove the proposals a run left. None is an empty list.
pub fn take_next(socket: &Path) -> Result<Vec<Action>> {
    let path = next_path(socket);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e).with_context(|| format!("read {}", path.display())),
    };
    std::fs::remove_file(&path).with_context(|| format!("remove {}", path.display()))?;
    serde_json::from_str(&text).with_context(|| format!("parse {}", path.display()))
}

/// The `next` tool's arguments as actions. Refuses kinds outside the catalog and more than
/// [`MAX_NEXT`] steps, so the bot can call it again with a fix.
pub fn parse_next(args: &Value) -> Result<Vec<Action>> {
    let steps = args["steps"].as_array().context("`steps` must be a list")?;
    if steps.len() > MAX_NEXT {
        bail!("propose at most {MAX_NEXT} steps, not {}", steps.len());
    }
    steps.iter().map(parse_step).collect()
}

fn parse_step(step: &Value) -> Result<Action> {
    let name = step["action"].as_str().context("every step needs an `action`")?;
    let kind = ActionKind::parse(name).with_context(|| format!("`{name}` is not an action kind; use one of {}", ActionKind::ALL.map(|k| k.name()).join(", ")))?;
    let text = |k: &str| step[k].as_str().map(str::trim).filter(|v| !v.is_empty()).map(str::to_string);
    let paths = step["paths"].as_array().map(|p| p.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
    Ok(Action { kind, artifact: text("artifact"), area: text("area").map(|a| a.to_ascii_lowercase()), paths, command: text("command"), why: text("why"), from: None })
}

fn save_next(socket: &Path, args: &Value) -> Result<usize> {
    let actions = parse_next(args)?;
    let path = next_path(socket);
    std::fs::write(&path, serde_json::to_string(&actions).context("serialize the steps")?).with_context(|| format!("write {}", path.display()))?;
    Ok(actions.len())
}

/// The PO's answer to one request.
#[derive(Debug, Clone, PartialEq)]
pub enum Verdict {
    Allow,
    Deny,
    Refuse(String),
    /// The PO's answers to an `AskUserQuestion` call: question text → chosen label(s) or own
    /// words. Claude Code gets them in the tool's input, next to the questions.
    Answer(serde_json::Map<String, Value>),
}

/// The tool Claude Code uses to ask the user multiple-choice questions.
pub const ASK_TOOL: &str = "AskUserQuestion";

/// One permission request waiting for the PO. Dropping `reply` denies it.
#[derive(Debug)]
pub struct Asked {
    pub request_id: String,
    pub tool: String,
    pub input: Value,
    pub reply: Sender<Verdict>,
}

/// Studio's end of the socket. Dropping it stops listening and removes the socket file.
pub struct Listener {
    path: PathBuf,
    stop: Arc<AtomicBool>,
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Wake the accept loop so it sees the flag. One that already ended has nothing to wake.
        if let Ok(wake) = UnixStream::connect(&self.path) {
            drop(wake);
        }
        if let Err(e) = std::fs::remove_file(&self.path)
            && e.kind() != std::io::ErrorKind::NotFound
        {
            logs::warn("bridge", &format!("cannot remove {}: {e}", self.path.display()));
        }
    }
}

/// Listen on `path`. Every request goes to `on_ask`; its answer is written back to the bridge.
pub fn listen(path: &Path, on_ask: impl Fn(Asked) + Send + Sync + 'static) -> Result<Listener> {
    if path.exists() {
        // A socket left by a run that crashed; nothing can be listening on it now.
        std::fs::remove_file(path).with_context(|| format!("remove stale {}", path.display()))?;
    }
    let listener = UnixListener::bind(path).with_context(|| format!("listen on {}", path.display()))?;
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let on_ask = Arc::new(on_ask);
    let ids = Arc::new(AtomicU64::new(1));
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            if flag.load(Ordering::SeqCst) {
                return;
            }
            let stream = match stream {
                Ok(s) => s,
                Err(e) => {
                    logs::warn("bridge", &format!("permission bridge connection failed: {e}"));
                    continue;
                }
            };
            let (on_ask, ids) = (on_ask.clone(), ids.clone());
            std::thread::spawn(move || serve_connection(stream, &*on_ask, &ids));
        }
    });
    Ok(Listener { path: path.to_path_buf(), stop })
}

/// One request per connection: a JSON line `{tool_name, input}` in, a verdict line out.
fn serve_connection(stream: UnixStream, on_ask: &dyn Fn(Asked), ids: &AtomicU64) {
    let mut line = String::new();
    let read = stream.try_clone().map(BufReader::new).and_then(|mut r| r.read_line(&mut line));
    let verdict = match read.map_err(anyhow::Error::from).and_then(|_| serde_json::from_str::<Value>(&line).context("bad request")) {
        Ok(req) => {
            let (reply, answer) = channel();
            let request_id = format!("p{}", ids.fetch_add(1, Ordering::SeqCst));
            on_ask(Asked { request_id, tool: req["tool_name"].as_str().unwrap_or("unknown").to_string(), input: req["input"].clone(), reply });
            match answer.recv() {
                Ok(Verdict::Allow) => allow(&req["input"]),
                Ok(Verdict::Answer(answers)) => allow(&with_answers(&req["input"], answers)),
                Ok(Verdict::Refuse(message)) => deny(&message),
                Ok(Verdict::Deny) => deny("The PO declined this in Conclave Studio."),
                Err(_) => deny("The run ended before the PO answered."),
            }
        }
        Err(e) => deny(&format!("Conclave Studio could not read the request: {e:#}")),
    };
    let mut out = &stream;
    if let Err(e) = writeln!(out, "{verdict}") {
        logs::warn("bridge", &format!("the permission bridge left before its answer: {e}"));
    }
}

fn allow(input: &Value) -> String {
    json!({"behavior": "allow", "updatedInput": input}).to_string()
}

/// The tool's input with the PO's answers added, as Claude Code expects them back.
pub fn with_answers(input: &Value, answers: serde_json::Map<String, Value>) -> Value {
    let mut out = input.clone();
    if let Some(fields) = out.as_object_mut() {
        fields.insert("answers".into(), Value::Object(answers));
    }
    out
}

fn deny(message: &str) -> String {
    json!({"behavior": "deny", "message": message}).to_string()
}

/// The bridge process: an MCP server on stdio with one tool, `approve`.
pub fn serve(socket: &Path, input: impl BufRead, mut output: impl Write) -> Result<()> {
    for line in input.lines() {
        let line = line.context("read from Claude Code")?;
        if line.trim().is_empty() {
            continue;
        }
        let msg: Value = serde_json::from_str(&line).with_context(|| format!("not JSON-RPC: {line}"))?;
        if let Some(response) = respond(socket, &msg) {
            writeln!(output, "{response}").and_then(|_| output.flush()).context("write to Claude Code")?;
        }
    }
    Ok(())
}

/// The answer to one MCP message; notifications get none.
fn respond(socket: &Path, msg: &Value) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let result = match msg["method"].as_str().unwrap_or_default() {
        "initialize" => json!({
            "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or(MCP_FALLBACK_VERSION),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": SERVER, "version": env!("CARGO_PKG_VERSION")},
        }),
        "ping" => json!({}),
        "tools/list" => json!({"tools": [tool_schema(), next_schema()]}),
        "tools/call" if msg["params"]["name"] == NEXT => match save_next(socket, &msg["params"]["arguments"]) {
            Ok(n) => json!({"content": [{"type": "text", "text": format!("Saved {n} next step(s) for the PO.")}]}),
            Err(e) => json!({"content": [{"type": "text", "text": format!("{e:#}")}], "isError": true}),
        },
        "tools/call" if msg["params"]["name"] == TOOL => {
            let text = ask_studio(socket, &msg["params"]["arguments"]).unwrap_or_else(|e| deny(&format!("Conclave Studio is not reachable: {e:#}")));
            json!({"content": [{"type": "text", "text": text}]})
        }
        other => return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("unknown method `{other}`")}})),
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}

fn tool_schema() -> Value {
    json!({
        "name": TOOL,
        "description": "Asks the product owner in Conclave Studio to allow or deny a tool call.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "tool_name": {"type": "string"},
                "input": {"type": "object"},
                "tool_use_id": {"type": "string"},
            },
            "required": ["tool_name", "input"],
        },
    })
}

fn next_schema() -> Value {
    let kinds: Vec<&str> = ActionKind::ALL.iter().filter(|k| **k != ActionKind::Unknown).map(|k| k.name()).collect();
    json!({
        "name": NEXT,
        "description": "Proposes up to three next steps to the product owner in Conclave Studio. Call it once, at the end of your turn.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "steps": {
                    "type": "array",
                    "maxItems": MAX_NEXT,
                    "items": {
                        "type": "object",
                        "properties": {
                            "action": {"type": "string", "enum": kinds},
                            "artifact": {"type": "string", "description": "Document or task id: ADR-0007, SPEC-0003 · T2."},
                            "area": {"type": "string", "description": "Area of the work, like api or web."},
                            "paths": {"type": "array", "items": {"type": "string"}},
                            "why": {"type": "string"},
                            "command": {"type": "string", "description": "The command to run, if there is one."},
                        },
                        "required": ["action"],
                    },
                },
            },
            "required": ["steps"],
        },
    })
}

fn ask_studio(socket: &Path, args: &Value) -> Result<String> {
    let stream = UnixStream::connect(socket).with_context(|| format!("connect {}", socket.display()))?;
    let request = json!({"tool_name": args["tool_name"], "input": args["input"]});
    let mut out = &stream;
    writeln!(out, "{request}").context("send the request")?;
    let mut verdict = String::new();
    BufReader::new(&stream).read_line(&mut verdict).context("read the verdict")?;
    if verdict.trim().is_empty() {
        bail!("Studio closed the connection without an answer");
    }
    Ok(verdict.trim().to_string())
}
