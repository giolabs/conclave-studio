//! Bot runs: one child process of the user's own agent CLI per run (ADR-0003), its stdout
//! mapped into `BotEvent` envelopes by the runtime's adapter.
//!
//! A run is one turn. It ends with exactly one `TurnCompleted`: the runtime's own, or one with
//! `ok: false` and the reason when the CLI is missing, exits early or is stopped (BR-6).

use crate::bridge::{self, Asked, Listener, Verdict};
use crate::claude_adapter;
use crate::discovery::budget::{Config as BudgetConfig, Meter};
use crate::codex_adapter::{self, CodexAdapter};
use crate::event::{Action, BotEvent, Envelope, Question};
use crate::pipeline::Role;
use crate::team::{self, BotDef, Runtime};
use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::thread::JoinHandle;

/// Bytes of stderr kept for the failure message.
const STDERR_TAIL: usize = 600;

/// How long a finished run waits for the rest of stderr.
const STDERR_WAIT: std::time::Duration = std::time::Duration::from_secs(1);

/// Everything needed to start one run.
#[derive(Debug, Clone)]
pub struct RunSpec {
    pub bot: Role,
    pub runtime: Runtime,
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub prompt: String,
    /// `thread/start` params for Codex.
    pub thread: Value,
    /// `turn/start` overrides for Codex: the bot's model and effort.
    pub turn: Value,
    /// Claude only: the permission bridge socket Studio listens on during the run.
    pub bridge: Option<PathBuf>,
    pub discovery: bool,
    pub git_base: Option<crate::git_base::Preparation>,
    pub assignment_review: Option<crate::assignment::Review>,
    pub grey_review: Option<crate::grey_review::ReviewRun>,
    pub discovery_budget: Option<BudgetConfig>,
    pub(crate) task_scope: Option<crate::task_scope::TaskScope>,
}

/// Where a Claude run's permission prompts go: Studio's executable and the socket.
pub struct BridgeTarget<'a> {
    pub exe: &'a Path,
    pub socket: PathBuf,
}

/// Continue a Claude Code session instead of starting a new one.
pub fn resume(spec: &mut RunSpec, session: &str) -> Result<()> {
    if spec.runtime != Runtime::Claude {
        bail!("only Claude Code runs can be continued; start a new run for this bot");
    }
    spec.args.extend(["--resume".to_string(), session.to_string()]);
    Ok(())
}

/// `prompt` with what the bot is told about the language of the PO's Studio window: its
/// messages to the PO follow the window (English or Spanish), while documents keep the
/// repository's own `lang` and code, commands and ids stay as they are.
pub fn in_language(prompt: &str, ui: &str) -> String {
    let note = match ui {
        "es" => "Write every message to the Product Owner in Spanish (Rioplatense, using \"vos\"), the language of their Conclave Studio window.",
        _ => "Write every message to the Product Owner in English, the language of their Conclave Studio window.",
    };
    format!("{prompt}\n\n{note} Documents keep the language set by `lang` in .conclave/config.toml, and code, commands, file names and ids stay as they are.")
}

/// The run for a bot's definition in `cwd` (its worktree when it writes code).
pub fn spec_for(def: &BotDef, cwd: &Path, prompt: &str, bridge_to: Option<BridgeTarget>) -> RunSpec {
    let mut args: Vec<String> = match def.runtime {
        Runtime::Claude => claude_adapter::ARGS.iter().map(|s| s.to_string()).collect(),
        Runtime::Codex => codex_adapter::ARGS.iter().map(|s| s.to_string()).collect(),
    };
    let mut bridge = None;
    if def.runtime == Runtime::Claude {
        args.extend(team::claude_args(def));
        if let Some(target) = bridge_to {
            args.extend(bridge::claude_args(target.exe, &target.socket));
            bridge = Some(target.socket);
        }
    }
    RunSpec {
        bot: def.role,
        runtime: def.runtime,
        program: PathBuf::from(def.runtime.program()),
        args,
        cwd: cwd.to_path_buf(),
        prompt: prompt.to_string(),
        thread: team::codex_thread_params(def, &cwd.to_string_lossy()),
        turn: team::codex_turn_params(def),
        bridge,
        discovery: false,
        git_base: None,
        assignment_review: None,
        grey_review: None,
        discovery_budget: None,
        task_scope: None,
    }
}

enum Input {
    Line(String),
    Eof,
    Approve { request_id: String, approve: bool, reply: Sender<bool> },
    Answer { request_id: String, answers: serde_json::Map<String, Value> },
    Asked(Asked),
    Pause,
    Resume,
    Stop,
}

/// A running bot. Dropping the handle does not stop the run; call [`RunHandle::stop`].
pub struct RunHandle {
    tx: Sender<Input>,
    thread: JoinHandle<()>,
    pub discovery: bool,
}

impl RunHandle {
    /// Pass the PO's decision on an approval request to the runtime.
    pub fn approve(&self, request_id: &str, approve: bool) -> Result<()> {
        let (reply, delivered) = channel();
        self.tx.send(Input::Approve { request_id: request_id.to_string(), approve, reply }).context("the run has ended")?;
        if !delivered.recv_timeout(std::time::Duration::from_secs(5)).context("Studio could not confirm the response")? {
            bail!("This request is no longer waiting.");
        }
        Ok(())
    }

    /// Pass the PO's answers to the questions of `request_id` to the runtime.
    pub fn answer_questions(&self, request_id: &str, answers: serde_json::Map<String, Value>) -> Result<()> {
        self.tx.send(Input::Answer { request_id: request_id.to_string(), answers }).context("the run has ended")
    }

    /// Suspend the run's processes until [`RunHandle::resume`]. Nothing is lost.
    pub fn pause(&self) -> Result<()> {
        self.tx.send(Input::Pause).context("the run has ended")
    }

    pub fn resume(&self) -> Result<()> {
        self.tx.send(Input::Resume).context("the run has ended")
    }

    /// Stop the run. It ends with a failed `TurnCompleted` saying it was stopped.
    pub fn stop(&self) -> Result<()> {
        self.tx.send(Input::Stop).context("the run has ended")
    }

    pub fn is_finished(&self) -> bool {
        self.thread.is_finished()
    }

    /// Wait until the run has ended and its last event was emitted.
    pub fn join(self) {
        if let Err(panic) = self.thread.join() {
            std::panic::resume_unwind(panic);
        }
    }
}

/// Start a run on its own thread. Every event goes to `emit`, wrapped for `spec.bot`.
pub fn start(spec: RunSpec, emit: impl FnMut(Envelope) + Send + 'static) -> RunHandle {
    let (tx, rx) = channel();
    let lines = tx.clone();
    let discovery = spec.discovery;
    let thread = std::thread::spawn(move || Run::new(spec, emit).drive(lines, rx));
    RunHandle { tx, thread, discovery }
}

struct Run<F> {
    spec: RunSpec,
    emit: F,
    completed: bool,
    codex: CodexAdapter,
    thread_id: Option<String>,
    codex_questions: HashMap<String, Value>,
    meter: Option<Meter>,
    waiting: HashSet<String>,
    task_questions: HashSet<String>,
    /// Claude permission requests waiting for the PO, by request id.
    pending: HashMap<String, Sender<Verdict>>,
    /// The CLI's process id, which is also its process group.
    pid: Option<u32>,
    paused: bool,
}

impl<F: FnMut(Envelope)> Run<F> {
    fn new(mut spec: RunSpec, emit: F) -> Self {
        let meter = spec.discovery_budget.take().map(Meter::new);
        Run { spec, emit, completed: false, codex: CodexAdapter::new(), thread_id: None, codex_questions: HashMap::new(),
            meter, waiting: HashSet::new(), task_questions: HashSet::new(), pending: HashMap::new(), pid: None, paused: false }
    }

    fn send(&mut self, event: BotEvent) {
        self.completed |= matches!(event, BotEvent::TurnCompleted { .. });
        if let BotEvent::QuestionAsked { request_id, .. } = &event
            && self.spec.task_scope.is_some()
        {
            self.task_questions.insert(request_id.clone());
        }
        if let BotEvent::QuestionAsked { request_id, .. } | BotEvent::ApprovalRequested { request_id, .. } = &event {
            self.waiting.insert(request_id.clone());
        }
        (self.emit)(Envelope::new(&team::key(self.spec.bot), event));
    }

    fn fail(&mut self, summary: String) {
        if !self.completed {
            self.send(BotEvent::TurnCompleted { ok: false, summary, duration_ms: None, cost_usd: None });
        }
    }

    fn drive(mut self, lines: Sender<Input>, rx: Receiver<Input>) {
        let name = self.spec.program.display().to_string();
        let _listener = match self.listen(&lines) {
            Ok(l) => l,
            Err(e) => return self.fail(format!("{e:#}")),
        };
        let mut child = match spawn(&self.spec) {
            Ok(child) => child,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return self.fail(format!("{name} CLI not found")),
            Err(e) => return self.fail(format!("cannot start {name}: {e}")),
        };
        self.pid = Some(child.id());
        let stderr = read_stderr(&mut child);
        read_stdout(&mut child, lines);
        let mut stdin = child.stdin.take();
        let outcome = self.pump(&mut stdin, &rx);
        let outcome = outcome.and(self.meter.as_mut().map_or(Ok(()), |meter| meter.update(false, false, true).map(|_| ())));
        drop(stdin);
        if outcome.is_err() || !self.completed {
            // The whole group, so tools the CLI started go with it. A group that already
            // exited has nothing to stop, and `kill` then fails with "no such process".
            if let Err(e) = signal_group(child.id(), "KILL")
                && matches!(child.try_wait(), Ok(None))
            {
                self.send(BotEvent::Warning { message: format!("cannot stop {name}: {e:#}") });
            }
        }
        let status = child.wait();
        // A grandchild may keep stderr open after the CLI is gone: don't wait for it forever.
        let err = stderr.recv_timeout(STDERR_WAIT).unwrap_or_default();
        match (outcome, status) {
            (Err(e), _) => self.fail(format!("{e:#}{}", tail_note(&err))),
            (Ok(()), Ok(s)) => self.fail(format!("{name} exited ({s}) before the turn completed{}", tail_note(&err))),
            (Ok(()), Err(e)) => self.fail(format!("{name}: {e}")),
        }
    }

    /// Claude: listen for permission requests for as long as the run lives.
    fn listen(&self, lines: &Sender<Input>) -> Result<Option<Listener>> {
        let Some(socket) = &self.spec.bridge else { return Ok(None) };
        let tx = std::sync::Mutex::new(lines.clone());
        let listener = bridge::listen(socket, move |asked| {
            // A request that arrives after the run ended is dropped, which denies it.
            if let Ok(tx) = tx.lock() {
                drop(tx.send(Input::Asked(asked)));
            }
        })?;
        Ok(Some(listener))
    }

    /// Feed the runtime and map its output until the turn completes or the output ends.
    fn pump(&mut self, stdin: &mut Option<ChildStdin>, rx: &Receiver<Input>) -> Result<()> {
        self.begin(stdin)?;
        loop {
            let input = if self.meter.is_some() {
                match rx.recv_timeout(std::time::Duration::from_millis(250)) {
                    Ok(input) => Some(input),
                    Err(RecvTimeoutError::Timeout) => None,
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            } else if let Ok(input) = rx.recv() {
                Some(input)
            } else {
                break;
            };
            if let Some(input) = input {
                match input {
                Input::Line(line) => self.line(&line, stdin)?,
                Input::Approve { request_id, approve, reply } => {
                    let delivered = self.waiting.contains(&request_id) && self.answer(stdin, &request_id, approve)?;
                    let skipped_deviation = delivered && self.task_questions.contains(&request_id);
                    if delivered {
                        self.resolved(request_id);
                    }
                    if reply.send(delivered).is_err() {
                        self.send(BotEvent::Warning {
                            message: "Studio stopped waiting for the permission response.".into(),
                        });
                    }
                    if skipped_deviation {
                        bail!("{}", crate::task_scope::WAITING_ON_REVISION);
                    }
                }
                Input::Answer { request_id, answers } => {
                    let paused = self.task_questions.contains(&request_id)
                        && answers.values().any(|answer| answer == crate::task_scope::PAUSE_FOR_REVISION);
                    if self.waiting.contains(&request_id) && self.answer_questions(stdin, &request_id, answers)? {
                        self.resolved(request_id);
                        if paused {
                            bail!("{}", crate::task_scope::WAITING_ON_REVISION);
                        }
                    }
                }
                Input::Asked(asked) => self.asked(asked),
                Input::Pause => self.set_paused(true)?,
                Input::Resume => self.set_paused(false)?,
                Input::Stop => bail!("stopped by the PO"),
                Input::Eof => break,
                }
            }
            if let Some(meter) = &mut self.meter
                && meter.update(!self.completed && !self.paused && self.waiting.is_empty(), !self.completed && !self.waiting.is_empty(), false)?.is_some()
            {
                bail!("Discovery has reached its execution budget.");
            }
            if self.completed {
                *stdin = None;
            }
        }
        Ok(())
    }

    /// Suspend or continue every process of the run (SIGSTOP / SIGCONT to its group).
    fn set_paused(&mut self, paused: bool) -> Result<()> {
        let Some(pid) = self.pid else { return Ok(()) };
        if self.paused == paused {
            return Ok(());
        }
        signal_group(pid, if paused { "STOP" } else { "CONT" })?;
        self.paused = paused;
        self.send(if paused { BotEvent::Paused } else { BotEvent::Resumed });
        Ok(())
    }

    fn begin(&mut self, stdin: &mut Option<ChildStdin>) -> Result<()> {
        match self.spec.runtime {
            Runtime::Claude => {
                write_line(stdin, &claude_adapter::user_message(&self.spec.prompt))?;
                // One turn per run: closing stdin lets `claude -p` exit after its result.
                *stdin = None;
                Ok(())
            }
            Runtime::Codex => {
                let version = env!("CARGO_PKG_VERSION");
                let message = if self.spec.discovery || self.spec.task_scope.is_some() { codex_adapter::initialize_discovery(1, version) } else { codex_adapter::initialize(1, version) };
                write_line(stdin, &message)
            }
        }
    }

    fn line(&mut self, line: &str, stdin: &mut Option<ChildStdin>) -> Result<()> {
        if let Some(meter) = &mut self.meter {
            meter.observe(self.spec.runtime, line);
        }
        let events = match self.spec.runtime {
            Runtime::Claude => claude_adapter::map_line(line),
            Runtime::Codex => {
                if (self.spec.discovery || self.spec.task_scope.is_some()) && self.codex_question(line, stdin)? { return Ok(()); }
                if self.spec.task_scope.is_some() && self.codex_task_edit(line, stdin)? { return Ok(()); }
                self.handshake(line, stdin)?;
                let events = self.codex.map_line(line);
                if self.spec.discovery {
                    events.into_iter().filter(|event| !matches!(event, BotEvent::SessionStarted { .. })).collect()
                } else {
                    events
                }
            }
        };
        for event in events {
            self.event(event, stdin)?;
        }
        Ok(())
    }

    /// AskUserQuestion is a Discovery tool. Its response resolves only the exact waiting request.
    fn codex_question(&mut self, line: &str, stdin: &mut Option<ChildStdin>) -> Result<bool> {
        let Ok(msg) = serde_json::from_str::<Value>(line) else { return Ok(false) };
        if msg["method"] != "item/tool/call" || msg.get("id").is_none() {
            return Ok(false);
        }
        let id = &msg["id"];
        let params = &msg["params"];
        let questions = serde_json::from_value::<Vec<Question>>(params["arguments"]["questions"].clone());
        if params["tool"] == "AskUserQuestion" && self.thread_id.is_some() && params["threadId"].as_str() == self.thread_id.as_deref()
            && let Ok(questions) = questions
            && (1..=3).contains(&questions.len())
            && questions.iter().all(|q| !q.question.trim().is_empty() && (2..=4).contains(&q.options.len()))
            && self.spec.task_scope.as_ref().is_none_or(|scope| scope.allows_question(&questions))
        {
            let request_id = id.to_string();
            self.codex_questions.insert(request_id.clone(), id.clone());
            self.send(BotEvent::QuestionAsked { request_id, questions });
        } else {
            write_line(stdin, &codex_adapter::question_response(id, false, "Invalid question. During implementation, use the governing ADR or SPEC ID as the question header.".into()))?;
        }
        Ok(true)
    }

    fn codex_task_edit(&mut self, line: &str, stdin: &mut Option<ChildStdin>) -> Result<bool> {
        let Ok(msg) = serde_json::from_str::<Value>(line) else { return Ok(false) };
        if msg["method"] != "item/fileChange/requestApproval" || msg.get("id").is_none() {
            return Ok(false);
        }
        let params = &msg["params"];
        let scope = self.spec.task_scope.as_ref().expect("task edit requires a scope");
        let verdict = (self.thread_id.is_some() && params["threadId"].as_str() == self.thread_id.as_deref()
            && params["grantRoot"].is_null()).then(|| params["itemId"].as_str()).flatten()
            .and_then(|id| self.codex.file_paths(id))
            .filter(|paths| !paths.is_empty())
            .context("Codex did not identify the files for this edit.")
            .and_then(|paths| paths.iter().try_for_each(|path| scope.permits_write(path)));
        write_line(stdin, &codex_adapter::approval_response(&msg["id"].to_string(), verdict.is_ok()))?;
        if let Err(error) = verdict {
            self.send(BotEvent::PermissionDenied { tool: "file change".into(), detail: error.to_string() });
        }
        Ok(true)
    }

    fn answer_questions(&mut self, stdin: &mut Option<ChildStdin>, request_id: &str, answers: serde_json::Map<String, Value>) -> Result<bool> {
        if self.spec.runtime == Runtime::Claude {
            return Ok(self.reply(request_id, Verdict::Answer(answers)));
        }
        let Some(id) = self.codex_questions.remove(request_id) else { return Ok(false) };
        write_line(stdin, &codex_adapter::question_response(&id, true, json!({"answers": answers}).to_string()))?;
        Ok(true)
    }

    fn resolved(&mut self, request_id: String) {
        self.waiting.remove(&request_id);
        self.task_questions.remove(&request_id);
        self.send(BotEvent::RequestResolved { request_id });
    }

    /// Codex: `initialize` → `initialized` + `thread/start` → `turn/start` with the prompt.
    fn handshake(&mut self, line: &str, stdin: &mut Option<ChildStdin>) -> Result<()> {
        let Ok(msg) = serde_json::from_str::<Value>(line) else { return Ok(()) };
        if msg.get("method").is_some() {
            return Ok(());
        }
        if let Some(err) = msg.get("error") {
            bail!("codex refused request {}: {}", msg["id"], err["message"].as_str().unwrap_or("unknown error"));
        }
        match msg["id"].as_u64() {
            Some(1) => {
                write_line(stdin, &codex_adapter::initialized())?;
                write_line(stdin, &json!({"id": 2, "method": "thread/start", "params": self.spec.thread}).to_string())
            }
            Some(2) => {
                let id = msg["result"]["thread"]["id"].as_str().context("thread/start answered without a thread id")?.to_string();
                if self.spec.discovery {
                    let model = msg["result"]["model"].as_str().map(str::to_string);
                    self.send(BotEvent::SessionStarted { session_id: id.clone(), model });
                }
                write_line(stdin, &codex_adapter::turn_start(3, &id, &self.spec.prompt, &self.spec.turn))?;
                self.thread_id = Some(id);
                Ok(())
            }
            _ => Ok(()),
        }
    }

    /// Emit one event. A request to run `conclave accept` is declined at once (BR-1).
    fn event(&mut self, event: BotEvent, stdin: &mut Option<ChildStdin>) -> Result<()> {
        if let BotEvent::ApprovalRequested { request_id, action: Action::Command { command }, .. } = &event
            && is_accept(command)
        {
            write_line(stdin, &codex_adapter::approval_response(request_id, false))?;
            self.send(BotEvent::PermissionDenied { tool: "conclave accept".into(), detail: format!("only the PO accepts: `{command}` was declined") });
            return Ok(());
        }
        self.send(event);
        Ok(())
    }

    /// A Claude permission request from the bridge. `conclave accept` is denied at once (BR-1).
    fn asked(&mut self, asked: Asked) {
        if let Some(scope) = &self.spec.task_scope {
            if matches!(asked.tool.as_str(), "Edit" | "MultiEdit" | "Write") {
                let result = asked.input["file_path"].as_str().context("The edit is missing its file path.")
                    .and_then(|path| scope.permits_write(path));
                if let Err(error) = result {
                    reply_scoped(&asked, Verdict::Refuse(error.to_string()));
                    self.send(BotEvent::PermissionDenied { tool: asked.tool, detail: error.to_string() });
                } else {
                    reply_scoped(&asked, Verdict::Allow);
                }
                return;
            }
            if asked.tool == bridge::ASK_TOOL &&
                !serde_json::from_value::<Vec<Question>>(asked.input["questions"].clone()).is_ok_and(|questions| scope.allows_question(&questions))
            {
                reply_scoped(&asked, Verdict::Refuse("Use the governing ADR or SPEC ID as the header and the options Keep the approved plan and Pause for revision.".into()));
                return;
            }
        }
        let action = claude_adapter::action(&asked.tool, &asked.input);
        if let Action::Command { command } = &action
            && is_accept(command)
        {
            // The bridge may have hung up already; then there is nobody to tell.
            let _bridge_gone = asked.reply.send(Verdict::Deny);
            self.send(BotEvent::PermissionDenied { tool: "conclave accept".into(), detail: format!("only the PO accepts: `{command}` was denied") });
            return;
        }
        if asked.tool == bridge::ASK_TOOL
            && let Ok(questions) = serde_json::from_value::<Vec<Question>>(asked.input["questions"].clone())
        {
            self.pending.insert(asked.request_id.clone(), asked.reply);
            self.send(BotEvent::QuestionAsked { request_id: asked.request_id, questions });
            return;
        }
        self.pending.insert(asked.request_id.clone(), asked.reply);
        self.send(BotEvent::ApprovalRequested { request_id: asked.request_id, action, reason: None });
    }

    fn answer(&mut self, stdin: &mut Option<ChildStdin>, request_id: &str, approve: bool) -> Result<bool> {
        if self.spec.runtime == Runtime::Codex {
            let response = if let Some(id) = self.codex_questions.remove(request_id) {
                codex_adapter::question_response(&id, false, "The Product Owner left these questions unanswered.".into())
            } else {
                codex_adapter::approval_response(request_id, approve)
            };
            write_line(stdin, &response)?;
            return Ok(true);
        }
        Ok(self.reply(request_id, if approve { Verdict::Allow } else { Verdict::Deny }))
    }

    /// Hand the PO's verdict to the Claude request that waits for it.
    fn reply(&mut self, request_id: &str, verdict: Verdict) -> bool {
        let delivered = self.pending.remove(request_id).is_some_and(|reply| reply.send(verdict).is_ok());
        if !delivered {
            self.send(BotEvent::Warning { message: format!("request {request_id} is no longer waiting") });
        }
        delivered
    }
}

fn reply_scoped(asked: &Asked, verdict: Verdict) {
    if asked.reply.send(verdict).is_err() {
        crate::logs::warn("bridge", &format!("the agent closed request {} before the scoped decision arrived", asked.request_id));
    }
}

/// True for `conclave accept ...`, also behind a path or a shell (`bash -lc "conclave accept"`).
fn is_accept(command: &str) -> bool {
    let words: Vec<&str> = command.split(|c: char| c.is_whitespace() || c == '"' || c == '\'').filter(|w| !w.is_empty()).collect();
    words.windows(2).any(|w| (w[0] == "conclave" || w[0].ends_with("/conclave")) && w[1] == "accept")
}

fn tail_note(stderr: &str) -> String {
    let t = stderr.trim();
    if t.is_empty() { String::new() } else { format!(": {t}") }
}

/// The PATH runs search for `claude` and `codex`. Apps started from Finder get a minimal PATH,
/// so the app sets the one from the user's login shell here at startup.
static SEARCH_PATH: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// Set the PATH every run uses. Only the first call counts.
pub fn set_search_path(path: String) -> Result<()> {
    SEARCH_PATH.set(path).map_err(|_| anyhow::anyhow!("the search PATH is already set"))
}

/// The PATH of the user's login shell (`$SHELL -l -c 'echo $PATH'`).
pub fn login_shell_path(shell: &str) -> Result<String> {
    let out = Command::new(shell).args(["-l", "-c", "printf %s \"$PATH\""]).stdin(Stdio::null()).output().with_context(|| format!("run {shell}"))?;
    let path = String::from_utf8(out.stdout).context("PATH is not UTF-8")?;
    if !out.status.success() || path.trim().is_empty() {
        bail!("{shell} gave no PATH ({})", out.status);
    }
    Ok(path.trim().to_string())
}

/// The PATH set at startup, if any.
pub fn search_path() -> Option<String> {
    SEARCH_PATH.get().cloned()
}

/// A command that finds `program` the way bot runs do (the login shell's PATH when set).
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    if let Some(path) = SEARCH_PATH.get() {
        cmd.env("PATH", path);
    }
    cmd
}

fn spawn(spec: &RunSpec) -> std::io::Result<Child> {
    let mut cmd = command(&spec.program);
    // Its own process group, so pause and stop reach the tools the CLI starts.
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    cmd.args(&spec.args).current_dir(&spec.cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()
}

/// Send `signal` to the process group led by `pid`, with the system's `kill`.
pub fn signal_group(pid: u32, signal: &str) -> Result<()> {
    let out = Command::new("kill").args([format!("-{signal}"), "--".to_string(), format!("-{pid}")]).output().context("run kill")?;
    if !out.status.success() {
        bail!("kill -{signal}: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}

fn write_line(stdin: &mut Option<ChildStdin>, line: &str) -> Result<()> {
    let pipe = stdin.as_mut().context("the runtime's stdin is already closed")?;
    writeln!(pipe, "{line}").and_then(|_| pipe.flush()).context("write to the runtime")
}

fn read_stdout(child: &mut Child, tx: Sender<Input>) {
    let Some(out) = child.stdout.take() else { return };
    std::thread::spawn(move || {
        for line in BufReader::new(out).lines() {
            let input = match line {
                Ok(l) => Input::Line(l),
                Err(e) => Input::Line(json!({"type": "studio_read_error", "message": e.to_string()}).to_string()),
            };
            if tx.send(input).is_err() {
                return;
            }
        }
        // The run may have ended already; then nobody waits for EOF.
        let _ignored_when_run_ended = tx.send(Input::Eof);
    });
}

fn read_stderr(child: &mut Child) -> Receiver<String> {
    let err = child.stderr.take();
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut e) = err
            && let Err(io) = e.read_to_string(&mut text)
        {
            text.push_str(&format!("\n(stderr unreadable: {io})"));
        }
        let start = text.len().saturating_sub(STDERR_TAIL);
        let start = (start..text.len()).find(|i| text.is_char_boundary(*i)).unwrap_or(text.len());
        // Nobody listens once the run gave up waiting; the tail is then not needed.
        let _unused_after_timeout = tx.send(text[start..].to_string());
    });
    rx
}

#[cfg(test)]
mod tests {
    use super::{in_language, is_accept};

    #[test]
    fn runner_reads_the_login_shell_path() {
        let path = super::login_shell_path("sh").unwrap();
        assert!(path.contains("/bin"), "{path}");
    }

    #[test]
    fn runner_spots_conclave_accept_in_any_shell_form() {
        assert!(is_accept("conclave accept ADR-0005"));
        assert!(is_accept("bash -lc \"conclave accept ADR-0005\""));
        assert!(is_accept("/usr/local/bin/conclave accept SPEC-0001"));
        assert!(!is_accept("conclave check ADR-0005"));
        assert!(!is_accept("echo accept"));
    }

    #[test]
    fn the_bot_answers_in_the_language_of_the_window() {
        let es = in_language("Explain ADR-0001.", "es");
        assert!(es.starts_with("Explain ADR-0001.\n\n") && es.contains("in Spanish") && es.contains("`lang`"));
        assert!(in_language("x", "en").contains("in English"));
        assert!(in_language("x", "fr").contains("in English"), "an unknown language falls back to English");
    }
}
