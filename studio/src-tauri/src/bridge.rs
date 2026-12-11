//! Permission bridge for Claude Code runs (ADR-0003 R-0003-8; SPEC-0004, PO decision 2026-12-10).
//!
//! `claude -p` can't show a permission prompt, so each run gets `--permission-prompt-tool`
//! pointing at a one-tool MCP server: Studio's own executable started as
//! `conclave-studio permission-bridge <socket>`. When Claude needs a permission, that server
//! asks Studio over a Unix domain socket under `.conclave/studio/` and waits for the PO.
//! No TCP anywhere: MCP runs over the server's stdio, Studio over the socket.

use crate::pipeline::Role;
use crate::logs;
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
    vec!["--mcp-config".into(), config.to_string(), "--permission-prompt-tool".into(), PROMPT_TOOL.into()]
}

/// The PO's answer to one request.
#[derive(Debug, Clone, PartialEq)]
pub enum Verdict {
    Allow,
    Deny,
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
        "tools/list" => json!({"tools": [tool_schema()]}),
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
