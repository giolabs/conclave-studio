//! Local Discovery checkpoint and the quota evidence supplied by each CLI.
use super::{Brief, PRODUCT_DIR, PRODUCT_DOCS, read_if_there};
use crate::event::{BotEvent, LimitStatus};
use crate::pipeline::log::studio_dir;
use crate::team::Runtime;
use anyhow::{Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;
use std::sync::Mutex;

static CHECKPOINT: Mutex<()> = Mutex::new(());
const FILE: &str = "discovery.json";

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Block {
    Usage,
    MonthlySpend,
    Context,
}

impl Block {
    pub fn from_error(summary: &str) -> Option<Self> {
        let summary = summary.to_lowercase();
        if summary.contains("monthly spend limit") || summary.contains("monthly spending limit") {
            Some(Self::MonthlySpend)
        } else if [
            "context window",
            "context_length_exceeded",
            "context length",
            "prompt is too long",
            "prompt too long",
        ]
        .iter()
        .any(|s| summary.contains(s))
        {
            Some(Self::Context)
        } else if [
            "usage limit",
            "rate limit",
            "rate_limit",
            "quota exceeded",
            "insufficient_quota",
            "hit your limit",
            "out of credits",
            "credit balance",
        ]
        .iter()
        .any(|s| summary.contains(s))
        {
            Some(Self::Usage)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Window {
    status: LimitStatus,
    resets_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Agent {
    windows: BTreeMap<String, Window>,
    observed_at: Option<u64>,
    failure: Option<Block>,
    #[serde(default)]
    setup: Option<Availability>,
}

impl Agent {
    fn record(&mut self, event: &BotEvent, now: u64) {
        match event {
            BotEvent::PlanUsage {
                window,
                status,
                resets_at_ms,
                ..
            } => {
                self.windows.insert(
                    window.clone(),
                    Window {
                        status: *status,
                        resets_at_ms: *resets_at_ms,
                    },
                );
                self.observed_at = Some(now);
            }
            BotEvent::TurnCompleted { ok: true, .. } => {
                self.failure = None;
                self.observed_at = Some(now);
            }
            BotEvent::TurnCompleted {
                ok: false, summary, ..
            } => {
                self.failure = Block::from_error(summary).or(self.failure);
                if self.failure.is_some() {
                    self.observed_at = Some(now);
                }
            }
            _ => {}
        }
    }

    fn availability(&self, runtime: Runtime, now: u64) -> AgentStatus {
        let active = |window: &Window| window.resets_at_ms.is_none_or(|reset| reset > now);
        let quota = self
            .windows
            .values()
            .any(|w| w.status == LimitStatus::Rejected && active(w));
        let reset_passed = self
            .windows
            .values()
            .any(|w| w.status == LimitStatus::Rejected && !active(w));
        let failure = match self.failure {
            Some(Block::Usage) if reset_passed && !quota => None,
            Some(Block::Context) => None,
            other => other,
        };
        let reason = failure.or(quota.then_some(Block::Usage));
        let recent = self
            .observed_at
            .is_some_and(|at| now.saturating_sub(at) < 900_000);
        AgentStatus {
            runtime,
            status: self.setup.unwrap_or_else(|| {
                if reason.is_some() {
                    Availability::Blocked
                } else if recent && !reset_passed {
                    Availability::Available
                } else {
                    Availability::Unknown
                }
            }),
            reason,
            limits: self
                .windows
                .iter()
                .filter(|(_, w)| w.status == LimitStatus::Rejected || w.resets_at_ms.is_some())
                .map(|(name, w)| Limit {
                    window: name.clone(),
                    rejected: w.status == LimitStatus::Rejected && active(w),
                    resets_at_ms: w.resets_at_ms,
                })
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Availability {
    Available,
    Blocked,
    Unknown,
    Missing,
    SignedOut,
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentStatus {
    pub runtime: Runtime,
    pub status: Availability,
    pub reason: Option<Block>,
    limits: Vec<Limit>,
}

impl AgentStatus {
    pub fn has_future_block(&self, now: u64) -> bool {
        self.limits
            .iter()
            .any(|limit| limit.rejected && limit.resets_at_ms.is_some_and(|at| at > now))
    }
}

#[derive(Debug, Clone, Serialize)]
struct Limit {
    window: String,
    rejected: bool,
    resets_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub runtime: Runtime,
    pub paused: Option<Block>,
    pub has_brief: bool,
    pub agents: [AgentStatus; 2],
    pub budget: super::budget::Budget,
    pub template: Option<super::Template>,
}

#[derive(Default, Deserialize, Serialize)]
pub struct Recovery {
    pub brief: Option<Brief>,
    pub runtime: Runtime,
    #[serde(default)]
    pub budget: super::budget::Budget,
    #[serde(default)]
    pub template: Option<super::Template>,
    #[serde(default)]
    pub session_id: Option<String>,
    paused: Option<Block>,
    claude: Agent,
    codex: Agent,
    answers: Map<String, Value>,
    #[serde(default)]
    last_answered: Option<String>,
}

impl Recovery {
    fn agent(&mut self, runtime: Runtime) -> &mut Agent {
        match runtime {
            Runtime::Claude => &mut self.claude,
            Runtime::Codex => &mut self.codex,
        }
    }

    pub fn status(&self, now: u64) -> Status {
        Status {
            runtime: self.runtime,
            paused: self.paused,
            has_brief: self.brief.is_some(),
            budget: self.budget.clone(),
            template: self.template,
            agents: [
                self.claude.availability(Runtime::Claude, now),
                self.codex.availability(Runtime::Codex, now),
            ],
        }
    }

    pub fn begin(&mut self, runtime: Runtime, brief: Option<Brief>) {
        self.runtime = runtime;
        self.session_id = None;
        self.paused = None;
        self.last_answered = None;
        self.agent(runtime).setup = None;
        if let Some(brief) = brief {
            self.brief = Some(brief);
        }
    }

    fn record(&mut self, runtime: Runtime, event: &BotEvent, now: u64, discovery: bool) {
        if !matches!(
            event,
            BotEvent::PlanUsage { .. } | BotEvent::TurnCompleted { .. }
        ) {
            return;
        }
        let agent = self.agent(runtime);
        agent.record(event, now);
        if discovery
            && let BotEvent::TurnCompleted {
                ok: false, summary, ..
            } = event
        {
            // A provider can report a failed turn with a generic summary after sending its quota event.
            self.paused = Block::from_error(summary).or(agent.availability(runtime, now).reason);
        }
    }

    pub fn set_setup(&mut self, runtime: Runtime, status: Option<Availability>) {
        self.agent(runtime).setup = status;
    }

    pub fn refresh(&mut self, runtime: Runtime, events: &[BotEvent], now: u64) {
        // A new authoritative sample replaces older windows. A missing/unsupported check leaves evidence intact.
        let agent = self.agent(runtime);
        let quota = events
            .iter()
            .any(|e| matches!(e, BotEvent::PlanUsage { .. }));
        let success = events
            .iter()
            .any(|e| matches!(e, BotEvent::TurnCompleted { ok: true, .. }));
        if quota || success {
            agent.windows.clear();
            if success || agent.failure == Some(Block::Usage) {
                agent.failure = None;
            }
        }
        for event in events {
            self.record(runtime, event, now, false);
        }
    }

    pub fn continuation(&self, root: &Path) -> Result<String> {
        let Some(brief) = &self.brief else {
            bail!("Enter the original idea to recover this Discovery.")
        };
        let mut brief = brief.clone();
        brief
            .inputs
            .retain(|path| super::input_path(root, path).is_ok());
        let mut files = Vec::new();
        for name in PRODUCT_DOCS {
            let path = format!("{PRODUCT_DIR}/{name}");
            if read_if_there(&root.join(&path))?.is_some() {
                files.push(path);
            }
        }
        let decisions = serde_json::to_string_pretty(&self.answers)?;
        Ok(format!(
            "{}\n\n## Recover the saved Discovery\nRead the existing product files first: {}. Also read existing ideas and ADRs. Continue from the last checkpoint, preserving written work and prior decisions. Keep incomplete drafts and finish their remaining sections. Only skip a review if the person already approved it in the saved answers. If the last review requested changes or has no recorded approval, finish that review before starting the next document. Do not duplicate ideas or ADRs.\n\nSaved answers from the Product Owner:\n{}",
            super::prompt(root, &brief)?,
            files.join(", "),
            decisions,
        ))
    }
}

pub fn load(root: &Path) -> Result<Recovery> {
    let dir = root.join(".conclave/studio");
    if let Some(data) = read_if_there(&dir.join(FILE))? {
        return Ok(serde_json::from_str(&data)?);
    }
    // Older installations forced Claude for Discovery. Preserve the last rejected PM turn and its reset.
    let mut recovered = Recovery::default();
    let replay = crate::replay::Replay::load(&crate::replay::dir(&dir))?;
    for env in replay.turn("pm") {
        recovered.record(Runtime::Claude, &env.event, 0, true);
    }
    Ok(recovered)
}

pub fn update<T>(root: &Path, edit: impl FnOnce(&mut Recovery) -> Result<T>) -> Result<T> {
    let _guard = CHECKPOINT
        .lock()
        .map_err(|_| anyhow::anyhow!("Discovery checkpoint is unavailable"))?;
    let mut data = load(root)?;
    let value = edit(&mut data)?;
    let dir = studio_dir(root)?;
    let mut file = tempfile::NamedTempFile::new_in(&dir)?;
    serde_json::to_writer(file.as_file_mut(), &data)?;
    file.flush()?;
    file.persist(dir.join(FILE))?;
    Ok(value)
}

pub fn record(root: &Path, runtime: Runtime, env: &BotEvent, now: u64) -> Result<()> {
    if matches!(
        env,
        BotEvent::PlanUsage { .. } | BotEvent::TurnCompleted { .. } | BotEvent::SessionStarted { .. }
    ) {
        update(root, |saved| {
            if let BotEvent::SessionStarted { session_id, .. } = env {
                saved.session_id = Some(session_id.clone());
            }
            saved.record(runtime, env, now, true);
            Ok(())
        })?;
    }
    Ok(())
}

pub fn record_answers(root: &Path, request_id: &str, answers: Map<String, Value>) -> Result<()> {
    update(root, |saved| {
        if saved.last_answered.as_deref() == Some(request_id) {
            bail!("This Discovery question has already been answered.");
        }
        saved.answers.extend(answers);
        saved.last_answered = Some(request_id.to_string());
        Ok(())
    })
}

/// An explicit availability check uses a minimal Claude turn in an empty directory.
/// No tools, MCP servers, project settings or Discovery data are sent.
pub fn check_claude(program: &Path) -> Result<Vec<BotEvent>> {
    use std::io::{BufRead, BufReader};
    use std::os::unix::process::CommandExt;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    let dir = tempfile::tempdir()?;
    let mut child = crate::runner::command(program)
        .args([
            "--print",
            "--output-format",
            "stream-json",
            "--verbose",
            "--no-session-persistence",
            "--max-turns",
            "1",
            "--tools",
            "",
            "--setting-sources",
            "",
            "--strict-mcp-config",
            "Reply with OK.",
        ])
        .current_dir(dir.path())
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let stdout = child.stdout.take().expect("piped stdout");
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    let deadline = Instant::now() + Duration::from_secs(8);
    let mut events = Vec::new();
    while let Ok(line) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        if Instant::now() >= deadline {
            break;
        }
        events.extend(
            crate::claude_adapter::map_line(&line)
                .into_iter()
                .filter(|e| {
                    matches!(
                        e,
                        BotEvent::PlanUsage { .. } | BotEvent::TurnCompleted { .. }
                    )
                }),
        );
        if events
            .iter()
            .any(|e| matches!(e, BotEvent::TurnCompleted { .. }))
        {
            break;
        }
    }
    if child.try_wait()?.is_none()
        && let Err(error) = crate::runner::signal_group(child.id(), "KILL")
        && child.try_wait()?.is_none()
    {
        return Err(error);
    }
    child.wait()?;
    Ok(events)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn usage(reset: u64) -> BotEvent {
        BotEvent::PlanUsage {
            window: "seven_day".into(),
            used_percent: None,
            resets_at_ms: Some(reset),
            status: LimitStatus::Rejected,
        }
    }

    fn failed(summary: &str) -> BotEvent {
        BotEvent::TurnCompleted {
            ok: false,
            summary: summary.into(),
            duration_ms: None,
            cost_usd: None,
        }
    }

    #[test]
    fn a_weekly_reset_does_not_clear_a_monthly_spend_block() {
        let mut saved = Recovery::default();
        saved.record(Runtime::Claude, &usage(20), 10, true);
        saved.record(
            Runtime::Claude,
            &failed("You've hit your monthly spend limit"),
            11,
            true,
        );
        let status = saved.status(30);
        assert_eq!(status.paused, Some(Block::MonthlySpend));
        assert!(matches!(status.agents[0].status, Availability::Blocked));
        assert_eq!(status.agents[0].limits[0].resets_at_ms, Some(20));
        assert!(!status.agents[0].limits[0].rejected);
        assert!(matches!(status.agents[1].status, Availability::Unknown));
    }

    #[test]
    fn elapsed_window_is_unverified_until_the_cli_reports_again() {
        let mut saved = Recovery::default();
        saved.record(Runtime::Claude, &usage(20), 10, true);
        saved.record(Runtime::Claude, &failed("Usage limit reached"), 11, true);
        assert!(matches!(
            saved.status(21).agents[0].status,
            Availability::Unknown
        ));
        assert_eq!(saved.status(21).paused, Some(Block::Usage));
        saved.refresh(
            Runtime::Claude,
            &[BotEvent::TurnCompleted {
                ok: true,
                summary: "OK".into(),
                duration_ms: None,
                cost_usd: None,
            }],
            22,
        );
        assert!(matches!(
            saved.status(23).agents[0].status,
            Availability::Available
        ));
        assert_eq!(saved.status(23).paused, Some(Block::Usage));
    }

    #[test]
    fn context_is_a_session_error_and_never_blocks_the_other_account() {
        let mut saved = Recovery::default();
        saved.record(Runtime::Claude, &failed("Prompt is too long"), 10, true);
        let status = saved.status(11);
        assert_eq!(status.paused, Some(Block::Context));
        assert!(status.agents.iter().all(|agent| agent.reason.is_none()));
    }
}
