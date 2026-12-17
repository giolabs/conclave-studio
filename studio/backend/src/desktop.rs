//! Shared desktop commands, state and background jobs for Tauri and Electron.

#[macro_use]
mod commands;
#[cfg(feature = "electron")]
mod electron;
#[cfg(feature = "app")]
mod tauri_host;

#[cfg(feature = "electron")]
pub use electron::run as run_electron;
#[cfg(feature = "app")]
pub use tauri_host::run as run_tauri;

use crate::branch_review;
use crate::account;
use crate::actions::{self, Planned, Proposal};
use crate::board::{self, Board};
use crate::document::{self, DocumentView};
use crate::inbox::{self, InboxItem};
use crate::install::{self, Plan, Tool};
use crate::repair::{self, Change};
use crate::requirements::{self, Requirement};
use crate::roadmap;
use crate::slop;
use crate::security;
use crate::library;
use crate::convert;
use crate::history;
use crate::logs;
use crate::models::{self, Choice, CodexModel, PlanPeak, Plans, Template, TeamModels};
use crate::pipeline::log::studio_dir;
use crate::replay::{self, Replay};
use crate::route::Action;
use crate::onboarding::{self, InitOptions, InitPreview, RepoInfo, ToolCheck};
use conclave::architecture;
use conclave::verify::{self, Outcome};
use crate::bridge;
use crate::design::{self, DesignBrief, DesignState};
use crate::discovery::{self, Brief, DiscoveryState};
use crate::dispatch;
use crate::event::{BotEvent, Envelope};
use crate::explorer;
use crate::pipeline::Role;
use crate::projects::{self, Project};
use crate::runner::{self, RunHandle};
use crate::setup::{self, RuntimeCheck};
use crate::team::{self, BotDef};
use crate::worktree::{self, Worktree};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use serde_json::Value;

type Emit = dyn Fn(&str, Value) -> Result<(), String> + Send + Sync;
type Confirm = dyn Fn(&str, &str, &str) -> Result<bool, String> + Send + Sync;

#[derive(Clone)]
struct Desktop(Arc<DesktopState>);

struct DesktopState {
    repo: Repo,
    runs: Runs,
    live: Live,
    plans: PlanState,
    job: Job,
    account: Mutex<account::SignIn>,
    data_dir: PathBuf,
    home: PathBuf,
    emit: Box<Emit>,
    confirm: Box<Confirm>,
}

impl Desktop {
    fn new(data_dir: PathBuf, home: PathBuf, repo_arg: Option<PathBuf>, emit: Box<Emit>, confirm: Box<Confirm>) -> Result<Self, String> {
        let repo = initial_repo(&data_dir, repo_arg)?;
        let live = repo.as_deref().map(kept_turns).unwrap_or_default();
        Ok(Self(Arc::new(DesktopState {
            repo: Repo(Mutex::new(repo)), live: Live(Mutex::new(live)),
            runs: Runs::default(), plans: PlanState::default(), job: Job::default(),
            account: Mutex::default(), data_dir, home, emit, confirm,
        })))
    }

    fn emit(&self, event: &str, payload: impl serde::Serialize) -> Result<(), String> {
        (self.0.emit)(event, serde_json::to_value(payload).map_err(|e| e.to_string())?)
    }

    #[cfg(feature = "electron")]
    fn shutdown(&self) -> Result<(), String> {
        let install_outcome = install_stop(&self.0.job);
        {
            let runs = runs_lock(&self.0.runs)?;
            for run in runs.values().filter(|r| !r.is_finished()) {
                if let Err(e) = run.stop() {
                    logs::warn("app", &format!("cannot stop a bot: {e:#}"));
                }
            }
        }
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while !running_bots(self).is_empty() && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(100));
        }
        install_outcome
    }
}

fn repo_arg() -> Option<PathBuf> {
    let mut args = std::env::args_os();
    while let Some(arg) = args.next() {
        if arg == "--repo" { return args.next().map(PathBuf::from); }
    }
    None
}

/// How often the board is recomputed. SPEC-0004 asks for updates within about a second.
const POLL: Duration = Duration::from_millis(800);

#[derive(Default)]
struct Repo(Mutex<Option<PathBuf>>);

fn current(repo: &Repo) -> Result<Option<PathBuf>, String> {
    repo.0.lock().map(|r| r.clone()).map_err(|e| format!("repo state is poisoned: {e}"))
}

fn repo_path(repo: &Repo) -> Result<Option<String>, String> {
    Ok(current(repo)?.map(|p| p.display().to_string()))
}

fn checkout_root(repo: &Repo, checkout: String) -> Result<PathBuf, String> {
    let path = root(repo)?;
    if path != Path::new(&checkout) { return Err("The open repository changed.".into()); }
    Ok(path)
}

fn initial_commit_files(repo: &Repo, checkout: String) -> Result<Vec<String>, String> {
    worktree::initial_files(&checkout_root(repo, checkout)?).map_err(text)
}

fn create_initial_commit(repo: &Repo, runs: &Runs, checkout: String, files: Vec<String>, message: String) -> Result<(), String> {
    let _runs = runs_lock(runs)?;
    worktree::initial_commit(&checkout_root(repo, checkout)?, &files, &message).map_err(text)
}

fn repo_files(repo: &Repo, checkout: String) -> Result<Vec<explorer::Entry>, String> {
    explorer::list(&checkout_root(repo, checkout)?).map_err(text)
}

fn repo_file_preview(repo: &Repo, checkout: String, path: String) -> Result<explorer::Preview, String> {
    explorer::preview(&checkout_root(repo, checkout)?, &path).map_err(text)
}

fn repo_document_path(repo: &Repo, checkout: String, id: String) -> Result<Option<String>, String> {
    explorer::document_path(&checkout_root(repo, checkout)?, &id).map_err(text)
}

fn repo_reveal_file(repo: &Repo, checkout: String, path: String) -> Result<(), String> {
    explorer::reveal(&checkout_root(repo, checkout)?, &path).map_err(text)
}

/// The document language configured by the open repository.
fn repo_document_language(repo: &Repo) -> Result<Option<String>, String> {
    use conclave::config::{CONFIG_FILE, Config};
    let root = root(repo)?;
    if !root.join(CONFIG_FILE).try_exists().map_err(|error| error.to_string())? {
        return Ok(None);
    }
    Config::load(&root).map(|cfg| Some(cfg.lang)).map_err(text)
}

/// Show the current repository's fixed config path in Finder.
fn reveal_repo_config(repo: &Repo) -> Result<(), String> {
    let config = root(repo)?.join(conclave::config::CONFIG_FILE);
    if !config.is_file() {
        return Err("No .conclave/config.toml yet".into());
    }
    let status = runner::command(Path::new("open"))
        .arg("-R")
        .arg(&config)
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("could not reveal {}", config.display()))
    }
}

/// Open a repository, or switch to another one. Bots run on the repository they were started
/// in, so switching waits until none is running.
fn open_repo(app: Desktop, repo: &Repo, runs: &Runs, live: &Live, path: String) -> Result<Board, String> {
    let root = PathBuf::from(&path);
    let switching = current(repo)?.is_some_and(|open| open != root);
    if switching && runs_lock(runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: stop them before you switch".to_string());
    }
    let snapshot = board::snapshot(&root).map_err(|e| format!("{e:#}"))?;
    let dir = data_dir(&app)?;
    projects::remember(&dir, &root).map_err(|e| format!("cannot remember {path}: {e:#}"))?;
    projects::set_closed(&dir, false).map_err(text)?;
    if current(repo)?.as_ref() != Some(&root) {
        *live_lock(live)? = kept_turns(&root);
    }
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = Some(root);
    Ok(snapshot)
}

/// Set the open repository up for conclave: the config (with the PO's choices, or what
/// `conclave init --yes` picks), the document folders and the six bot definitions. Runs
/// only from the PO's click.
fn init_repo(repo: &Repo, options: Option<InitOptions>) -> Result<Board, String> {
    let root = root(repo)?;
    onboarding::init(&root, options.unwrap_or_default()).map_err(|e| format!("cannot set up conclave: {e:#}"))?;
    board::snapshot(&root).map_err(|e| format!("{e:#}"))
}

/// The setup wizard's live preview of these answers. Writes nothing.
fn init_preview(repo: &Repo, options: InitOptions) -> Result<InitPreview, String> {
    onboarding::preview(&root(repo)?, options).map_err(|e| format!("{e:#}"))
}

/// What the first-launch screens need to start: whether they were finished before, the
/// app's version and the repositories an earlier install remembered.
#[derive(serde::Serialize)]
struct OnboardingState {
    done: bool,
    version: &'static str,
    previous: Vec<Project>,
}

fn onboarding_state(app: Desktop) -> Result<OnboardingState, String> {
    let dir = data_dir(&app)?;
    Ok(OnboardingState { done: onboarding::is_done(&dir), version: env!("CARGO_PKG_VERSION"), previous: projects::list(&dir).map_err(text)? })
}

/// git and gh, next to the runtimes. Runs the tools, so it is async.
fn onboarding_tools() -> Result<Vec<ToolCheck>, String> {
    Ok(onboarding::check_tools())
}

/// Look at a folder before opening it: git, stack, and whether conclave is set up.
fn repo_inspect(path: String) -> Result<RepoInfo, String> {
    onboarding::inspect(Path::new(&path)).map_err(|e| format!("{e:#}"))
}

/// End the first-launch screens. Unless `import_previous`, only the open repository stays
/// in the list. Returns the list as it is now.
fn studio_account_status(app: Desktop) -> Result<account::Status, String> {
    account::SignIn::status(&app.0.data_dir).map_err(text)
}

fn studio_account_start(app: Desktop, provider: account::Provider) -> Result<account::Device, String> {
    app.0.account.lock().map_err(|error| error.to_string())?.start(provider, &app.0.data_dir).map_err(text)
}

fn studio_account_open(app: Desktop) -> Result<(), String> {
    app.0.account.lock().map_err(|error| error.to_string())?.open(&app.0.data_dir).map_err(text)
}

fn studio_account_poll(app: Desktop) -> Result<account::Poll, String> {
    app.0.account.lock().map_err(|error| error.to_string())?.poll(&app.0.data_dir).map_err(text)
}

fn studio_account_cancel(app: Desktop) -> Result<(), String> {
    app.0.account.lock().map_err(|error| error.to_string())?.cancel();
    Ok(())
}

fn onboarding_finish(app: Desktop, repo: &Repo, import_previous: bool) -> Result<Vec<Project>, String> {
    let dir = data_dir(&app)?;
    onboarding::finish(&dir, current(repo)?.as_deref(), import_previous).map_err(|e| format!("{e:#}"))?;
    projects::list(&dir).map_err(text)
}

fn data_dir(app: &Desktop) -> Result<PathBuf, String> {
    Ok(app.0.data_dir.clone())
}

/// The repositories opened before, most recent first.
fn repo_list(app: Desktop) -> Result<Vec<Project>, String> {
    projects::list(&data_dir(&app)?).map_err(text)
}

/// Close the open repository and go back to the picker; the next launch starts there too.
/// Refused while bots run in it, like switching.
fn repo_close(app: Desktop, repo: &Repo, runs: &Runs, live: &Live) -> Result<Vec<Project>, String> {
    if runs_lock(runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: stop them before you close it".to_string());
    }
    let dir = data_dir(&app)?;
    projects::set_closed(&dir, true).map_err(text)?;
    *live_lock(live)? = Replay::default();
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = None;
    projects::list(&dir).map_err(text)
}

/// Take a repository off the list. Its files stay as they are.
fn repo_forget(app: Desktop, path: String) -> Result<Vec<Project>, String> {
    let dir = data_dir(&app)?;
    projects::forget(&dir, Path::new(&path)).map_err(text)?;
    projects::list(&dir).map_err(text)
}

fn board_snapshot(repo: &Repo) -> Result<Option<Board>, String> {
    match current(repo)? {
        Some(root) => board::snapshot(&root).map(Some).map_err(|e| format!("{e:#}")),
        None => Ok(None),
    }
}

fn root(repo: &Repo) -> Result<PathBuf, String> {
    current(repo)?.ok_or_else(|| "open a repository first".to_string())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn text(e: anyhow::Error) -> String {
    format!("{e:#}")
}

fn inbox_items(repo: &Repo) -> Result<Vec<InboxItem>, String> {
    let root = root(repo)?;
    let mut items = inbox::inbox(&root).map_err(text)?;
    if root.join(crate::pipeline::log::STUDIO_DIR).join("assignments").is_dir()
        && items.iter().any(|item| item.task.is_some())
    {
        let routing = actions::Routing::load(&root, board::snapshot(&root).map_err(text)?).map_err(text)?;
        for item in &mut items {
            if let Some(task) = &mut item.task {
                task.proposal = crate::assignment::proposal(&root, &routing, &item.card).map_err(text)?;
            }
        }
    }
    Ok(items)
}

/// The open project's document formats and what converting them would write.
fn convert_scan(repo: &Repo) -> Result<convert::Scan, String> {
    convert::scan(&root(repo)?).map_err(text)
}

/// "Don't ask again" for converting the open project.
fn convert_dismiss(repo: &Repo) -> Result<(), String> {
    convert::dismiss(&root(repo)?).map_err(text)
}

/// Close the project at `path`, convert its documents with `convert-progress` events, and
/// leave it closed: the webview reopens it, which is the last step the PO sees.
fn convert_run(app: Desktop, repo: &Repo, runs: &Runs, live: &Live, path: String) -> Result<convert::Progress, String> {
    if runs_lock(runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: let them finish or stop them before you convert".to_string());
    }
    *live_lock(live)? = Replay::default();
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = None;
    let mut emit = |p: convert::Progress| {
        if let Err(e) = app.emit("convert-progress", &p) {
            logs::warn("convert", &format!("cannot report progress: {e}"));
        }
    };
    convert::run(Path::new(&path), &mut emit).map_err(text)
}

fn document_view(repo: &Repo, id: String) -> Result<DocumentView, String> {
    document::view(&root(repo)?, &id).map_err(text)
}

fn document_diff(repo: &Repo, path: String, commit: String) -> Result<String, String> {
    document::diff(&root(repo)?, &path, &commit).map_err(text)
}

fn architecture_preview(repo: &Repo, id: String) -> Result<architecture::Preview, String> {
    let root = root(repo)?;
    let mut preview = architecture::preview(&root, &id).map_err(|error| format!("{error:#}"))?;
    preview.branch = document::branch(&root);
    Ok(preview)
}

fn architecture_attach(repo: &Repo, id: String) -> Result<(), String> {
    architecture::attach(&root(repo)?, &id).map_err(|error| format!("{error:#}"))
}

fn architecture_request_changes(repo: &Repo, target: architecture::review::ReviewTarget, note: String) -> Result<(), String> {
    let root = root(repo)?;
    let _lock = architecture_review_lock(&root)?;
    let note = note.trim();
    if note.is_empty() {
        return Err("Write a note for the Tech Lead.".into());
    }
    let edge = target.proposed_edge(&root).map_err(text)?;
    let note = format!("{note}\n\n{}", target.references(&edge.tasks));
    inbox::request_changes(&root, &target.spec, &note, now_ms()).map(|_| ()).map_err(text)
}

fn architecture_propose_revision(repo: &Repo, target: architecture::review::ReviewTarget) -> Result<String, String> {
    let root = root(repo)?;
    let _lock = architecture_review_lock(&root)?;
    architecture::review::propose_revision(&root, &target).map_err(|error| format!("{error:#}"))
}

fn architecture_review_lock(root: &Path) -> Result<std::fs::File, String> {
    let lock = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false)
        .open(studio_dir(root).map_err(text)?.join("architecture-review.lock")).map_err(|error| error.to_string())?;
    lock.lock().map_err(|error| error.to_string())?;
    Ok(lock)
}

fn roadmap_plan(repo: &Repo) -> Result<Option<roadmap::ProductPlan>, String> {
    roadmap::read(&root(repo)?).map_err(text)
}

fn slop_status(app: Desktop, repo: &Repo) -> Result<slop::Status, String> {
    slop::status(&root(repo)?, &app.0.home).map_err(text)
}

fn slop_scan(app: Desktop, repo: &Repo, scope: slop::Scope) -> Result<slop::Report, String> {
    slop::scan(&root(repo)?, &app.0.home, scope).map_err(|error| format!("{error:#}"))
}

fn slop_detail(app: Desktop, repo: &Repo, file: String, line: usize, rule: String) -> Result<slop::Detail, String> {
    slop::detail(&root(repo)?, &app.0.home, &file, line, &rule).map_err(text)
}

fn slop_add_guidance(app: Desktop, repo: &Repo, rule: String) -> Result<Option<String>, String> {
    let checkout = root(repo)?;
    let title = "Add SlopLens guidance?";
    let message = format!("Append the official guidance for {rule} to CLAUDE.md in this repository?");
    if !(app.0.confirm)(title, &message, "Add guidance")? || current(repo)?.as_ref() != Some(&checkout) {
        return Ok(None);
    }
    slop::add_guidance(&checkout, &app.0.home, &rule).map(Some).map_err(text)
}

fn security_workspace(repo: &Repo) -> Result<security::Workspace, String> {
    security::workspace(&root(repo)?).map_err(|error| format!("{error:#}"))
}

fn security_import(repo: &Repo, scope: security::Scope, raw: String, checkout: String) -> Result<security::Report, String> {
    let root = root(repo)?;
    if root.canonicalize().map_err(|error| error.to_string())? != Path::new(&checkout).canonicalize().map_err(|error| error.to_string())? {
        return Err("The active repository changed. Reopen the report from the correct workspace.".into());
    }
    security::import(&root, scope, &raw).map_err(|error| format!("{error:#}"))
}

fn activity_documents(repo: &Repo) -> Result<Vec<library::ActivityDocument>, String> {
    Ok(library::activity_documents(&root(repo)?))
}

fn documents(repo: &Repo) -> Result<Vec<library::DocRow>, String> {
    library::documents(&root(repo)?).map_err(text)
}

fn search(repo: &Repo, query: String) -> Result<Vec<library::SearchHit>, String> {
    library::search(&root(repo)?, &query, 20).map_err(text)
}

fn answer_question(repo: &Repo, id: String, line: usize, key: char, note: Option<String>) -> Result<(), String> {
    inbox::answer(&root(repo)?, &id, line, key, note.as_deref(), now_ms()).map_err(text)
}

/// Resolve an assumption marked `[?]`, or an empty `applies_to`, with what the PO wrote.
fn resolve_grey_zone(repo: &Repo, id: String, line: usize, field: Option<String>, text: String) -> Result<(), String> {
    inbox::resolve(&root(repo)?, &id, line, field.as_deref(), &text, now_ms()).map_err(self::text)
}

/// Answer a grey zone that has no options with the PO's own words.
fn answer_in_words(repo: &Repo, id: String, line: usize, words: String) -> Result<(), String> {
    inbox::answer_in_words(&root(repo)?, &id, line, &words, now_ms()).map_err(text)
}

fn request_changes(repo: &Repo, id: String, note: String) -> Result<(), String> {
    inbox::request_changes(&root(repo)?, &id, &note, now_ms()).map(|_| ()).map_err(text)
}

fn run_check(repo: &Repo, id: String) -> Result<Vec<Outcome>, String> {
    let root = root(repo)?;
    let idx = conclave::index::Index::build(&root).map_err(text)?;
    verify::run(&root, inbox::find(&idx, &id).map_err(text)?).map_err(text)
}

/// Accept only after the PO confirms in a native dialog (R-0003-5). The webview can ask, but it
/// can't skip the dialog: it is shown here, in the backend. Returns the new status, or None
/// when the PO cancels.
fn accept(app: Desktop, repo: &Repo, runs: &Runs, id: String) -> Result<Option<String>, String> {
    let root = root(repo)?;
    let title = format!("Accept {id}?");
    let message = format!("{title} It is written to the repo as your decision. An accepted ADR becomes version 1.0.0 and immutable; to change it, write a new ADR.");
    let confirmed = (app.0.confirm)(&title, &message, &format!("Accept {id}"))?;
    if !confirmed || current(repo)?.as_ref() != Some(&root) {
        return Ok(None);
    }
    let status = inbox::accept(&root, &id, now_ms()).map_err(text)?;
    if status == "ready" && id.starts_with("SPEC-")
        && let Err(error) = propose_assignments(app, repo, runs, id)
    {
        logs::info("assignment", &format!("The PM did not start suggesting assignments: {error}"));
    }
    Ok(Some(status.to_string()))
}

/// The bots running now, one run per bot at a time.
#[derive(Default)]
struct Runs(Mutex<HashMap<Role, RunHandle>>);

fn runs_lock<'a>(runs: &'a Runs) -> Result<std::sync::MutexGuard<'a, HashMap<Role, RunHandle>>, String> {
    runs.0.lock().map_err(|e| format!("run state is poisoned: {e}"))
}

fn team_list(repo: &Repo) -> Result<Vec<BotDef>, String> {
    team::load_all(&root(repo)?).map_err(text)
}

fn team_save(repo: &Repo, def: BotDef) -> Result<BotDef, String> {
    let root = root(repo)?;
    // A bad `handles` or `owns` would break routing for the whole team (ADR-0005).
    team::profile(&def, &actions::areas(&root).map_err(text)?).map_err(text)?;
    team::save(&root, &def).map_err(text)
}

fn worktrees(repo: &Repo) -> Result<Vec<Worktree>, String> {
    worktree::list(&root(repo)?).map_err(text)
}

fn task_branch_review(repo: &Repo, role: Role, task: String) -> Result<branch_review::Review, String> {
    branch_review::view(&root(repo)?, role, &task).map_err(text)
}

fn task_branch_diff(repo: &Repo, role: Role, task: String, head: String, path: String) -> Result<String, String> {
    branch_review::file_diff(&root(repo)?, role, &task, &head, &path).map_err(text)
}

fn worktree_remove(repo: &Repo, role: Role, task: String) -> Result<(), String> {
    worktree::remove(&root(repo)?, role, &task).map_err(text)
}

/// What the bots' current turns reported, for a webview that loads again.
#[derive(Default)]
struct Live(Mutex<Replay>);

/// The plan usage the runs reported, for the usage guard.
#[derive(Default)]
struct PlanState(Mutex<Plans>);

fn plans_lock<'a>(plans: &'a PlanState) -> Result<std::sync::MutexGuard<'a, Plans>, String> {
    plans.0.lock().map_err(|e| format!("plan usage state is poisoned: {e}"))
}

fn live_lock<'a>(live: &'a Live) -> Result<std::sync::MutexGuard<'a, Replay>, String> {
    live.0.lock().map_err(|e| format!("live bot state is poisoned: {e}"))
}

/// The turns a repository's bots left the last time Studio had it open. A repository whose
/// turns cannot be read starts with none, and the log says why.
fn kept_turns(root: &Path) -> Replay {
    let loaded = studio_dir(root).map_err(|e| format!("{e:#}")).and_then(|dir| Replay::load(&replay::dir(&dir)).map_err(|e| format!("{e:#}")));
    loaded.unwrap_or_else(|e| {
        logs::warn("app", &format!("the bots' last turns in {} are not shown: {e}", root.display()));
        Replay::default()
    })
}

/// The events of each bot's current turn. The webview reads them when it starts, so a
/// pending approval or a bot's last message survives a reload.
fn bot_replay(live: &Live) -> Result<Vec<Envelope>, String> {
    Ok(live_lock(live)?.events())
}

/// How many conversation entries the webview gets: the newest, across every bot.
const HISTORY_SHOWN: usize = 2000;

/// What every bot of the open repository said and did, oldest first, for the live feed and
/// Bot detail. It outlives turns, restarts and quitting the app.
fn bot_history(repo: &Repo) -> Result<Vec<history::Entry>, String> {
    let root = root(repo)?;
    history::read(&studio_dir(&root).map_err(text)?, HISTORY_SHOWN).map_err(text)
}

/// What goes wrong in a run, in Studio's log. Bot text and prompts stay out of it.
fn log_event(env: &Envelope) {
    let source = format!("bot {}", env.bot);
    match &env.event {
        BotEvent::Warning { message } => logs::warn(&source, message),
        BotEvent::PermissionDenied { tool, detail } => logs::warn(&source, &format!("{tool} was refused: {detail}")),
        BotEvent::TurnCompleted { ok: false, summary, .. } => logs::error(&source, &format!("the run failed: {summary}")),
        _ => {}
    }
}

/// Keep the event for a webview that loads later, then send it to the one that is open.
fn deliver(app: &Desktop, root: &Path, runtime: team::Runtime, env: &Envelope) {
    log_event(env);
    if let BotEvent::PlanUsage { .. } = env.event {
        match app.0.plans.0.lock() {
            Ok(mut plans) => plans.record(runtime, env),
            Err(e) => logs::error("app", &format!("plan usage state is poisoned, the usage guard misses this report: {e}")),
        }
    }
    let kept = studio_dir(root).and_then(|dir| history::append(&dir, env, now_ms()));
    if let Err(e) = kept {
        logs::warn("app", &format!("{}'s conversation history misses an event: {e:#}", env.bot));
    }
    match app.0.live.0.lock() {
        Ok(mut replay) => {
            replay.record(env);
            let saved = studio_dir(root).and_then(|dir| replay.save(&replay::dir(&dir), &env.bot));
            if let Err(e) = saved {
                logs::warn("app", &format!("{}'s turn is not kept for the next launch: {e:#}", env.bot));
            }
        }
        Err(e) => logs::error("app", &format!("live bot state is poisoned, a reload will not show this event: {e}")),
    }
    if let Err(e) = app.emit("bot-event", env) {
        logs::warn("app", &format!("cannot deliver a bot event, the window is gone: {e}"));
    }
}

/// The next steps a run proposed through the bridge's `next` tool (ADR-0005).
fn proposals(root: &Path, role: Role) -> anyhow::Result<Vec<Action>> {
    bridge::take_next(&bridge::socket_path(root, role)?)
}

/// What the run left besides its own events when its turn ends: the next steps it proposed,
/// and for a coding run that ended well, its task handed to QA.
fn turn_end(root: &Path, role: Role, task: Option<&str>, ok: bool) -> Vec<BotEvent> {
    let mut out = vec![];
    match proposals(root, role) {
        Ok(actions) if !actions.is_empty() => out.push(BotEvent::NextActions { actions }),
        Ok(_) => {}
        Err(e) => out.push(BotEvent::Warning { message: format!("the next steps it proposed are lost: {e:#}") }),
    }
    if let Some(task) = task {
        let moved = if ok { dispatch::finished(root, task, now_ms()).map(|_| ()) }
            else { dispatch::interrupted(root, task, now_ms()) };
        if let Err(error) = moved {
            out.push(BotEvent::Warning { message: format!("{task} stays where it is: {error:#}") });
        }
    }
    out
}

/// Send every event to the webview. When the turn ends, the run's proposals come first.
struct RunContext {
    task: Option<String>,
    task_checkout: Option<(PathBuf, crate::task_scope::TaskScope)>,
    discovery: bool,
    review: Option<crate::grey_review::ReviewRun>,
    assignment: Option<crate::assignment::Review>,
    git_base: Option<crate::git_base::Preparation>,
}

fn emitter(app: Desktop, root: PathBuf, runtime: team::Runtime, role: Role, context: RunContext) -> impl FnMut(Envelope) + Send + 'static {
    let mut response = String::new();
    move |mut env: Envelope| {
        if context.assignment.is_some() || context.git_base.is_some() {
            match &mut env.event {
                BotEvent::TextDelta { .. } => return,
                BotEvent::Text { text } => {
                    response.push_str(text);
                    response.push('\n');
                    return;
                }
                BotEvent::TurnCompleted { ok, summary, .. } if *ok => {
                    let spanish = UI_LANG.lock().is_ok_and(|lang| lang.as_str() == "es");
                    response.push_str(summary);
                    let result = if let Some(review) = &context.assignment {
                        review.save(&root, &response).map(|count| review.summary(count, spanish))
                    } else if let Some(preparation) = &context.git_base {
                        finish_git_base(&app, &root, preparation, &response).map(|()| {
                            if spanish { "El primer commit de Git está listo. Ya podés iniciar la implementación." }
                            else { "The first Git commit is ready. You can now start implementation." }.into()
                        })
                    } else { unreachable!("checked structured run") };
                    match result {
                        Ok(message) => {
                            *summary = message;
                            let message = Envelope::new(&env.bot, BotEvent::Text { text: summary.clone() });
                            deliver(&app, &root, runtime, &message);
                        }
                        Err(error) => {
                            *ok = false;
                            *summary = if context.git_base.is_some() { error.to_string() }
                                else if spanish { "El PM no devolvió recomendaciones que se puedan usar. Reintentá o elegí el bot en la Bandeja.".into() }
                                else { "The PM returned no usable recommendations. Try again or pick a bot in Decision Inbox.".into() };
                            logs::warn("app", &format!("could not finish structured run: {error:#}"));
                        }
                    }
                }
                _ => {}
            }
        }
        if context.discovery && let Err(error) = discovery::recovery::record(&root, runtime, &env.event, now_ms()) {
            logs::warn("discovery", &format!("could not save runtime state: {error:#}"));
        }
        if let (Some(review), BotEvent::TurnCompleted { ok, summary, .. }) = (&context.review, &env.event)
            && let Err(error) = review.finish(&root, (!ok).then_some(summary.as_str()), now_ms())
        {
            logs::warn("review", &format!("could not save the review result: {error:#}"));
        }
        if let (Some(task), Some((checkout, scope)), BotEvent::TurnCompleted { ok, summary, .. }) =
            (&context.task, &context.task_checkout, &mut env.event)
            && *ok && let Err(error) = branch_review::ready(&root, checkout, role, task, scope.documents())
        {
            *ok = false;
            *summary = error.to_string();
        }
        let extra = match env.event {
            BotEvent::TurnCompleted { ok, .. } => turn_end(&root, role, context.task.as_deref(), ok),
            _ => vec![],
        };
        let (next, warnings): (Vec<_>, Vec<_>) = extra.into_iter().map(|e| Envelope::new(&env.bot, e)).partition(|e| matches!(e.event, BotEvent::NextActions { .. }));
        let events: Vec<Envelope> = next.into_iter().chain([env]).chain(warnings).collect();
        for env in &events {
            deliver(&app, &root, runtime, env);
        }
    }
}

/// A bot's definition with what it runs with now: the team model, or its own, stepped
/// down when the usage guard acts.
fn bot_for_run(app: &Desktop, root: &Path, role: Role) -> Result<BotDef, String> {
    let def = team::load(root, role).map_err(text)?;
    let settings = models::load(root).map_err(text)?;
    let guarding = plans_lock(&app.0.plans)?.guarding(&settings.guard, now_ms());
    let choice = models::effective(&def, &settings, guarding.as_ref());
    if choice.source == models::Source::Guard {
        logs::info("app", &format!("usage guard: {} runs on {} · {}", team::key(role), choice.model.as_deref().unwrap_or("default"), choice.effort.as_deref().unwrap_or("default")));
    }
    Ok(models::for_run(def, &choice))
}

/// The language of the window (`en` or `es`), which the webview reports when it loads. Bots
/// write to the PO in it.
static UI_LANG: Mutex<String> = Mutex::new(String::new());

/// The webview's language, for the runs started from now on.
fn set_ui_language(lang: String) -> Result<(), String> {
    *UI_LANG.lock().map_err(|e| format!("the window language is poisoned: {e}"))? = lang;
    Ok(())
}

/// The run for `def` in `cwd`, with Claude's permission prompts routed to Studio and the bot
/// told to write to the PO in the window's language.
fn prepare(root: &Path, def: &BotDef, cwd: &Path, prompt: &str) -> Result<runner::RunSpec, String> {
    let ui = UI_LANG.lock().map_err(|e| format!("the window language is poisoned: {e}"))?.clone();
    let prompt = &runner::in_language(prompt, &ui);
    // Claude asks for permissions through Studio's own executable, started as the bridge.
    let exe = std::env::current_exe().map_err(|e| format!("cannot find Studio's executable: {e}"))?;
    let socket = bridge::socket_path(root, def.role).map_err(text)?;
    Ok(runner::spec_for(def, cwd, prompt, Some(runner::BridgeTarget { exe: &exe, socket })))
}

fn launch(app: Desktop, runs: &Runs, root: PathBuf, spec: runner::RunSpec, task: Option<String>) -> Result<(), String> {
    launch_with_checkpoint(app, runs, root, spec, task, |_| Ok(()))
}

fn launch_with_checkpoint(
    app: Desktop, runs: &Runs, root: PathBuf, spec: runner::RunSpec, task: Option<String>,
    checkpoint: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let mut live = runs_lock(runs)?;
    launch_locked(app, &mut live, root, spec, task, checkpoint)
}

fn launch_locked(
    app: Desktop, live: &mut HashMap<Role, RunHandle>, root: PathBuf, mut spec: runner::RunSpec,
    task: Option<String>, checkpoint: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    live.retain(|_, run| !run.is_finished());
    let role = spec.bot;
    if live.contains_key(&role) {
        return Err(format!("{} is already running; stop it first", team::key(role)));
    }
    let runtime = spec.runtime;
    // Steps a crashed run proposed are not this run's.
    let stale = proposals(&root, role).map_err(text)?;
    if !stale.is_empty() {
        logs::info("app", &format!("dropped {} next step(s) a previous {} run left", stale.len(), team::key(role)));
    }
    checkpoint(&root)?;
    if let Some(config) = &mut spec.discovery_budget {
        config.budget = discovery::recovery::load(&root).map_err(text)?.budget;
        config.budget.can_start().map_err(text)?;
    }
    let task_checkout = spec.task_scope.clone().map(|scope| (spec.cwd.clone(), scope));
    let context = RunContext { task, task_checkout, discovery: spec.discovery, review: spec.grey_review.take(), assignment: spec.assignment_review.take(), git_base: spec.git_base.take() };
    if let Some(review) = &context.review {
        review.start(&root).map_err(text)?;
    }
    let run = runner::start(spec, emitter(app, root, runtime, role, context));
    live.insert(role, run);
    Ok(())
}

/// Confirm a SPEC assignment. Repo plugin stories keep their own dispatch behavior.
fn assign_task(app: Desktop, repo: &Repo, runs: &Runs, task: String, role: Role) -> Result<(), String> {
    let root = root(repo)?;
    if dispatch::split_task(&task).is_ok() {
        {
            let _runs = runs_lock(runs)?;
            dispatch::confirm(&root, &task, role, now_ms()).map_err(text)?;
        }
        if !worktree::has_commit(&root).unwrap_or(true)
            && let Err(error) = prepare_git_base(app, repo, runs, root.display().to_string())
        {
            logs::info("git base", &format!("Automatic preparation did not start: {error}"));
        }
        return Ok(());
    }
    let board = board::snapshot(&root).map_err(text)?;
    let card = board.cards.iter().find(|c| c.id == task).ok_or_else(|| format!("{task} is not on the board"))?;
    let action = actions::task_action(card);
    let routing = actions::Routing::load(&root, board).map_err(text)?;
    let decided = actions::decide(&root, &routing, &action, Some(role), false, now_ms()).map_err(text)?;
    run_decided(app, runs, root, &decided, &action).map(|_| ())
}

fn finish_git_base(app: &Desktop, root: &Path, preparation: &crate::git_base::Preparation, response: &str) -> anyhow::Result<()> {
    let _runs = runs_lock(&app.0.runs).map_err(anyhow::Error::msg)?;
    if worktree::has_commit(root)? {
        return Ok(());
    }
    preparation.commit(root, response)
}

fn prepare_git_base(app: Desktop, repo: &Repo, runs: &Runs, checkout: String) -> Result<(), String> {
    let root = checkout_root(repo, checkout)?;
    worktree::initialize_if_needed(&root).map_err(text)?;
    let (preparation, prompt) = crate::git_base::Preparation::new(&root).map_err(text)?;
    let def = bot_for_run(&app, &root, Role::TechLead)?;
    let mut spec = runner::spec_for(&def, preparation.directory(), &prompt, None);
    match def.runtime {
        team::Runtime::Claude => spec.args.extend([
            "--tools".into(), String::new(), "--setting-sources".into(), String::new(),
            "--strict-mcp-config".into(), "--json-schema".into(), crate::git_base::SCHEMA.into(),
        ]),
        team::Runtime::Codex => {
            spec.thread["sandbox"] = serde_json::json!("read-only");
            spec.thread["approvalPolicy"] = serde_json::json!("never");
        }
    }
    spec.git_base = Some(preparation);
    launch_with_checkpoint(app.clone(), runs, root, spec, None, |root| {
        record_ask(&app, root, Role::TechLead, history::Asked {
            text: "Prepare the first local Git commit".into(), about: None,
        })
    })
}

fn propose_assignments(app: Desktop, repo: &Repo, runs: &Runs, spec_id: String) -> Result<(), String> {
    let root = root(repo)?;
    let (review, prompt) = crate::assignment::Review::prepare(&root, &spec_id).map_err(text)?;
    let def = bot_for_run(&app, &root, Role::Pm)?;
    let mut spec = prepare(&root, &def, &root, &prompt)?;
    spec.assignment_review = Some(review);
    match spec.runtime {
        team::Runtime::Claude => spec.args.extend(["--tools".into(), String::new(), "--json-schema".into(), crate::assignment::SCHEMA.into()]),
        team::Runtime::Codex => {
            spec.thread["sandbox"] = serde_json::json!("read-only");
            spec.thread["approvalPolicy"] = serde_json::json!("never");
        }
    }
    launch_with_checkpoint(app.clone(), runs, root, spec, None, |root| {
        record_ask(&app, root, Role::Pm, history::Asked {
            text: "Suggest task assignments".into(), about: Some(spec_id),
        })
    })
}

fn start_task(app: Desktop, repo: &Repo, runs: &Runs, task: String) -> Result<Role, String> {
    let root = root(repo)?;
    let mut live = runs_lock(runs)?;
    let role = dispatch::ready_to_start(&root, &task).map_err(text)?;
    if live.get(&role).is_some_and(|run| !run.is_finished()) {
        return Err(format!("{} is already running; wait for it to finish", team::key(role)));
    }
    let def = bot_for_run(&app, &root, role)?;
    let prompt = dispatch::task_prompt(&root, &task).map_err(text)?;
    let wt = worktree::ensure(&root, role, &task).map_err(text)?;
    let checkout = Path::new(&wt.path);
    if worktree::git(checkout, &["symbolic-ref", "--short", "HEAD"]).map_err(text)?.trim() != wt.branch {
        return Err("The worktree is on a different branch. Restore the task branch before starting.".into());
    }
    let scope = crate::task_scope::TaskScope::new(&root, checkout, &task).map_err(text)?;
    let prompt = prompt + &scope.prompt();
    let mut spec = prepare(&root, &def, checkout, &prompt)?;
    if spec.runtime == team::Runtime::Codex {
        spec.thread["dynamicTools"] = serde_json::json!([crate::codex_adapter::discovery_question_tool()]);
    }
    spec.task_scope = Some(scope);
    let asked = history::Asked { text: prompt, about: Some(task.clone()) };
    launch_locked(app.clone(), &mut live, root, spec, Some(task.clone()), |root| {
        record_ask(&app, root, role, asked)?;
        dispatch::started(root, &task, now_ms()).map_err(text)
    })?;
    Ok(role)
}

/// Every markdown file of the open repo, grouped by whether Studio reads it, and whether the
/// repo says enough to plan without a discovery.
fn doc_map(repo: &Repo) -> Result<conclave::docmap::DocMap, String> {
    conclave::docmap::map(&root(repo)?).map_err(text)
}

/// The folder new projects go in by default.
fn projects_dir() -> Result<String, String> {
    Ok(discovery::projects_dir().map_err(text)?.to_string_lossy().into_owned())
}

/// A new project folder for an idea with no code yet. Returns its path, to open next.
fn project_create(parent: String, name: String, git_init: bool) -> Result<String, String> {
    let dir = discovery::create_project(Path::new(&parent), &name, git_init).map_err(text)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Start the PM on a discovery with the PO's brief. A repo with no conclave config gets the
/// defaults first, since the discovery writes an idea and ADRs.
fn discovery_start(app: Desktop, repo: &Repo, runs: &Runs, brief: Brief, template: Option<discovery::Template>) -> Result<(), String> {
    let root = root(repo)?;
    let prompt = discovery::prompt(&root, &brief).map_err(text)?;
    if runs_lock(runs)?.get(&Role::Pm).is_some_and(|r| !r.is_finished()) {
        return Err("the PM is already running; stop it first".to_string());
    }
    if discovery::ensure_setup(&root, &brief.lang).map_err(text)? {
        logs::info("app", &format!("discovery: set up conclave with defaults in {}", root.display()));
    }
    let mut def = bot_for_run(&app, &root, Role::Pm)?;
    if let Some(template) = template {
        models::apply_template(&mut def, template.into());
    }
    let saved = discovery::recovery::load(&root).map_err(text)?;
    let spec = discovery_spec(&root, &def, &prompt, saved.budget)?;
    launch_with_checkpoint(app, runs, root, spec, None, |root| {
        discovery::recovery::update(root, |saved| {
            saved.budget.can_start()?;
            saved.template = template;
            saved.begin(def.runtime, Some(brief));
            Ok(())
        }).map_err(text)
    })
}

fn discovery_spec(root: &Path, def: &BotDef, prompt: &str, budget: discovery::budget::Budget) -> Result<runner::RunSpec, String> {
    let mut spec = prepare(root, def, root, prompt)?;
    spec.discovery = true;
    spec.discovery_budget = Some(discovery::budget::Config { root: root.to_path_buf(), budget });
    if def.runtime == team::Runtime::Codex {
        spec.thread["dynamicTools"] = serde_json::json!([crate::codex_adapter::discovery_question_tool()]);
    }
    Ok(spec)
}

fn discovery_availability(repo: &Repo) -> Result<discovery::recovery::Status, String> {
    let root = root(repo)?;
    discovery::recovery::load(&root).map(|saved| saved.status(now_ms())).map_err(text)
}

fn discovery_check_agents(repo: &Repo, runtime: Option<team::Runtime>) -> Result<discovery::recovery::Status, String> {
    use discovery::recovery::Availability;
    let root = root(repo)?;
    let before = discovery::recovery::load(&root).map_err(text)?.status(now_ms());
    let mut checked = Vec::new();
    for target in [team::Runtime::Claude, team::Runtime::Codex].into_iter().filter(|target| runtime.is_none_or(|selected| selected == *target)) {
        let program = Path::new(target.program());
        let setup = setup::check_program(target, program);
        let availability = if !setup.installed { Some(Availability::Missing) } else if !setup.logged_in { Some(Availability::SignedOut) } else { None };
        let events = if availability.is_some() {
            vec![]
        } else if target == team::Runtime::Codex {
            models::codex_limits(program).unwrap_or_else(|error| {
                logs::warn("discovery", &format!("Codex usage could not be checked: {error:#}"));
                vec![]
            })
        } else if before.agents.iter().find(|agent| agent.runtime == target).is_some_and(|agent| agent.has_future_block(now_ms())) {
            vec![]
        } else {
            discovery::recovery::check_claude(program).unwrap_or_else(|error| {
                logs::warn("discovery", &format!("Claude usage could not be checked: {error:#}"));
                vec![]
            })
        };
        checked.push((target, availability, events));
    }
    discovery::recovery::update(&root, |saved| {
        for (target, availability, events) in checked {
            saved.set_setup(target, availability);
            saved.refresh(target, &events, now_ms());
        }
        Ok(saved.status(now_ms()))
    }).map_err(text)
}

fn discovery_resume(app: Desktop, repo: &Repo, runs: &Runs, runtime: team::Runtime, brief: Option<Brief>) -> Result<(), String> {
    use discovery::recovery::{Availability, Block};
    let root = root(repo)?;
    let mut saved = discovery::recovery::load(&root).map_err(text)?;
    if let Some(brief) = brief.clone() {
        saved.brief = Some(brief);
    }
    let status = saved.status(now_ms());
    let selected = status.agents.iter().find(|agent| agent.runtime == runtime).expect("both runtimes are present");
    if matches!(selected.status, Availability::Blocked | Availability::Missing | Availability::SignedOut) {
        return Err("This agent is unavailable. Check its status before continuing.".into());
    }
    if status.paused.is_some() && !matches!(selected.status, Availability::Available)
        && !(status.paused == Some(Block::Context) && status.runtime == runtime) {
        return Err("Check the agent’s availability before continuing.".into());
    }
    let mut def = bot_for_run(&app, &root, Role::Pm)?;
    if runtime == team::Runtime::Claude && let Some(template) = saved.template {
        models::apply_template(&mut def, template.into());
    }
    if def.runtime != runtime {
        def.runtime = runtime;
        def.model = None;
        def.effort = None;
    }
    let prompt = saved.continuation(&root).map_err(text)?;
    let spec = discovery_spec(&root, &def, &prompt, saved.budget)?;
    launch_with_checkpoint(app, runs, root, spec, None, |root| {
        discovery::recovery::update(root, |saved| {
            saved.budget.can_start()?;
            saved.begin(runtime, brief);
            Ok(())
        }).map_err(text)
    })
}

fn discovery_extend(runs: &Runs, repo: &Repo) -> Result<(), String> {
    let runs = runs_lock(runs)?;
    if runs.get(&Role::Pm).is_some_and(|run| !run.is_finished()) {
        return Err("Wait for Discovery to finish pausing.".into());
    }
    let root = root(repo)?;
    discovery::recovery::update(&root, |saved| saved.budget.extend_time()).map_err(text)
}

/// Start the Designer on the design of a repo that has its product documents.
fn design_start(app: Desktop, repo: &Repo, runs: &Runs, brief: DesignBrief) -> Result<(), String> {
    let root = root(repo)?;
    let prompt = design::prompt(&brief).map_err(text)?;
    if runs_lock(runs)?.get(&Role::Designer).is_some_and(|r| !r.is_finished()) {
        return Err("the Designer is already running; stop it first".to_string());
    }
    let def = discovery::for_questions(bot_for_run(&app, &root, Role::Designer)?);
    let spec = prepare(&root, &def, &root, &prompt)?;
    launch(app, runs, root, spec, None)
}

/// Pick the Designer's design run up where it stopped, in the same conversation.
fn design_continue(app: Desktop, repo: &Repo, runs: &Runs, live: &Live) -> Result<(), String> {
    let session = live_lock(live)?.session(&team::key(Role::Designer)).ok_or_else(|| "the Designer has no conversation to continue".to_string())?;
    let root = root(repo)?;
    let def = discovery::for_questions(bot_for_run(&app, &root, Role::Designer)?);
    let mut spec = prepare(&root, &def, &root, "Continue the design where you left off.")?;
    runner::resume(&mut spec, &session).map_err(text)?;
    launch(app, runs, root, spec, None)
}

/// A screen's prompt, to copy.
fn design_prompt(repo: &Repo, path: String) -> Result<String, String> {
    design::prompt_text(&root(repo)?, &path).map_err(text)
}

/// Whether Pencil is on this Mac, for the design brief.
fn design_tools() -> Result<design::Tools, String> {
    Ok(design::tools())
}

/// What the design has written and drawn so far.
fn design_state(repo: &Repo) -> Result<DesignState, String> {
    design::state(&root(repo)?).map_err(text)
}

/// A screen the Designer exported to the repo, as a data URL.
fn design_image(repo: &Repo, path: String) -> Result<String, String> {
    design::image(&root(repo)?, &path).map_err(text)
}

/// What the discovery has written so far.
fn discovery_state(repo: &Repo) -> Result<DiscoveryState, String> {
    discovery::state(&root(repo)?).map_err(text)
}

/// The next actions with the bot Studio would send each one to (ADR-0005): what the bots
/// proposed, through the `next` tool or as commands in their replies, and the tasks that wait.
fn next_actions(repo: &Repo, proposals: Vec<Proposal>) -> Result<Vec<Planned>, String> {
    let root = root(repo)?;
    let routing = actions::Routing::load(&root, board::snapshot(&root).map_err(text)?).map_err(text)?;
    Ok(actions::plan(&routing, &proposals))
}

/// Run a next action with the bot its route names, or the one the PO picked, and log it
/// (R-0005-5). `remember` saves the PO's pick for this kind of action and area.
fn dispatch_action(app: Desktop, repo: &Repo, runs: &Runs, action: Action, runner: Option<Role>, remember: bool) -> Result<Role, String> {
    if action.kind.writes_code() && action.artifact.as_deref().is_some_and(|id| dispatch::split_task(id).is_ok()) {
        return Err("Confirm the task in Decision Inbox and start it from Team Board.".into());
    }
    let root = root(repo)?;
    let routing = actions::Routing::load(&root, board::snapshot(&root).map_err(text)?).map_err(text)?;
    let decided = actions::decide(&root, &routing, &action, runner, remember, now_ms()).map_err(text)?;
    run_decided(app, runs, root, &decided, &action)
}

/// Start the run a dispatch decided, and log it (R-0005-5).
fn run_decided(app: Desktop, runs: &Runs, root: PathBuf, decided: &actions::Decided, action: &Action) -> Result<Role, String> {
    let role = decided.entry.bot;
    if runs_lock(runs)?.get(&role).is_some_and(|r| !r.is_finished()) {
        return Err(format!("{} is already running; stop it first", team::key(role)));
    }
    let def = bot_for_run(&app, &root, role)?;
    let cwd = match &decided.entry.worktree {
        Some(label) => PathBuf::from(worktree::ensure(&root, role, label).map_err(text)?.path),
        None => root.clone(),
    };
    actions::log(&root, &decided.entry).map_err(text)?;
    let spec = prepare(&root, &def, &cwd, &actions::prompt(action))?;
    launch(app, runs, root, spec, None)?;
    Ok(role)
}

/// Run a bot on the repo itself with the PO's words (the PM writing an idea, the Tech Lead
/// revising an ADR). Bots that write code only run through task dispatch (R-0003-7).
fn run_bot(app: Desktop, repo: &Repo, runs: &Runs, role: Role, prompt: String, asked: Option<history::Asked>) -> Result<(), String> {
    if role.implements_tasks() || role == Role::Po {
        return Err(format!("{} works on tasks: assign it one from the board", team::key(role)));
    }
    let root = root(repo)?;
    let def = bot_for_run(&app, &root, role)?;
    let spec = prepare(&root, &def, &root, &prompt)?;
    let asked = asked.unwrap_or(history::Asked { text: prompt, about: None });
    record_ask(&app, &root, role, asked)?;
    launch(app, runs, root, spec, None)
}

fn fill_grey_zones(app: Desktop, repo: &Repo, runs: &Runs, id: String, prompt: String, label: String) -> Result<(), String> {
    let root = root(repo)?;
    let review = crate::grey_review::ReviewRun::prepare(&root, &id, now_ms()).map_err(text)?;
    let role = review.author;
    let def = bot_for_run(&app, &root, role)?;
    let mut spec = prepare(&root, &def, &root, &prompt)?;
    spec.grey_review = Some(review);
    launch_with_checkpoint(app.clone(), runs, root, spec, None, |root| {
        record_ask(&app, root, role, history::Asked { text: label, about: Some(id) })
    })
}

/// Keep what the PO asked in the bot's conversation and show it in the open window.
fn record_ask(app: &Desktop, root: &Path, role: Role, asked: history::Asked) -> Result<(), String> {
    let studio = studio_dir(root).map_err(text)?;
    let entry = history::ask(&studio, &team::key(role), asked, now_ms()).map_err(text)?;
    app.emit("bot-asked", &entry).map_err(|e| format!("cannot show the question in the window: {e}"))
}

/// Continue a bot's last Claude Code session with the PO's words, for a run that Studio's
/// closing cut off. Like `run_bot`, only for bots that don't write code.
fn continue_bot(app: Desktop, repo: &Repo, runs: &Runs, live: &Live, role: Role, prompt: String) -> Result<(), String> {
    if role.implements_tasks() || role == Role::Po {
        return Err(format!("{} works on tasks: assign it one from the board", team::key(role)));
    }
    let session = live_lock(live)?.session(&team::key(role)).ok_or_else(|| format!("{} has no conversation to continue", team::key(role)))?;
    let root = root(repo)?;
    if role == Role::Pm {
        let saved = discovery::recovery::load(&root).map_err(text)?;
        if saved.session_id.as_deref() == Some(session.as_str()) && saved.brief.is_some() {
            return discovery_resume(app, repo, runs, saved.runtime, None);
        }
    }
    let def = bot_for_run(&app, &root, role)?;
    let mut spec = prepare(&root, &def, &root, &prompt)?;
    runner::resume(&mut spec, &session).map_err(text)?;
    launch(app, runs, root, spec, None)
}

fn stop_bot(runs: &Runs, role: Role) -> Result<(), String> {
    let live = runs_lock(runs)?;
    let run = live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    run.stop().map_err(text)
}

/// Pause or resume one bot, or every running bot when `role` is not given.
fn set_paused(runs: &Runs, role: Option<Role>, paused: bool) -> Result<(), String> {
    let live = runs_lock(runs)?;
    let act = |run: &RunHandle| if paused { run.pause() } else { run.resume() };
    match role {
        Some(role) => act(live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?).map_err(text),
        None => live.values().filter(|run| !run.is_finished()).try_for_each(act).map_err(text),
    }
}

/// The team's models as the Models screen shows them.
#[derive(serde::Serialize)]
struct ModelsView {
    bots: Vec<BotDef>,
    settings: TeamModels,
    /// The template every bot matches; `None` is Custom.
    template: Option<Template>,
    /// For Custom: what each bot changed from `settings.template`.
    changes: Vec<(Role, Vec<&'static str>)>,
    /// What each bot runs with now.
    choices: Vec<Choice>,
    /// The plan window that makes the usage guard act now.
    guarding: Option<PlanPeak>,
    /// The fullest plan window reported, acting or not.
    peak: Option<PlanPeak>,
}

fn models_view(root: &Path, plans: &Plans) -> Result<ModelsView, String> {
    let bots = team::load_all(root).map_err(text)?;
    let settings = models::load(root).map_err(text)?;
    let now = now_ms();
    let guarding = plans.guarding(&settings.guard, now);
    let choices = bots.iter().map(|d| models::effective(d, &settings, guarding.as_ref())).collect();
    let changes = bots.iter().map(|d| (d.role, models::differences(d, settings.template))).filter(|(_, c)| !c.is_empty()).collect();
    Ok(ModelsView { template: models::current_template(&bots), changes, choices, guarding, peak: plans.peak(now), bots, settings })
}

fn team_models(repo: &Repo, plans: &PlanState) -> Result<ModelsView, String> {
    models_view(&root(repo)?, &*plans_lock(plans)?)
}

/// Put every bot on a template; each bot's file is rewritten.
fn team_use_template(repo: &Repo, plans: &PlanState, template: Template) -> Result<ModelsView, String> {
    let root = root(repo)?;
    models::use_template(&root, template).map_err(text)?;
    models_view(&root, &*plans_lock(plans)?)
}

/// Save the team model switch and the usage guard.
fn team_models_save(repo: &Repo, plans: &PlanState, settings: TeamModels) -> Result<ModelsView, String> {
    let root = root(repo)?;
    models::save(&root, &settings).map_err(text)?;
    models_view(&root, &*plans_lock(plans)?)
}

/// The PO keeps full models: the guard stays out until the limit that triggered it resets.
fn guard_keep_full(repo: &Repo, plans: &PlanState) -> Result<ModelsView, String> {
    let root = root(repo)?;
    let mut plans = plans_lock(plans)?;
    let settings = models::load(&root).map_err(text)?;
    let now = now_ms();
    if let Some(peak) = plans.guarding(&settings.guard, now) {
        // Without a reset time, keep full models for one 5-hour window.
        plans.kept_until_ms = Some(peak.resets_at_ms.unwrap_or(now + 5 * 3_600_000));
    }
    models_view(&root, &plans)
}

/// The models `codex app-server` offers the signed-in account. Starts Codex, so it is async.
fn codex_model_list() -> Result<Vec<CodexModel>, String> {
    models::codex_models(Path::new(team::Runtime::Codex.program())).map_err(text)
}

/// Whether `claude` and `codex` are installed and signed in. Runs the CLIs, so it is async.
fn setup_check() -> Result<Vec<RuntimeCheck>, String> {
    Ok(setup::check_all())
}

/// Open Terminal on the runtime's install or login command. The CLI signs the user in;
/// Studio only starts it.
fn setup_fix(runtime: team::Runtime) -> Result<Option<String>, String> {
    setup::fix_in_terminal(runtime).map_err(text)
}

/// The install or update that is running, if any: one at a time.
#[derive(Default)]
struct Job(Mutex<Option<u32>>);

fn home(app: &Desktop) -> Result<PathBuf, String> {
    Ok(app.0.home.clone())
}

fn tool(id: &str) -> Result<Tool, String> {
    requirements::tool(id).ok_or_else(|| format!("unknown tool `{id}`"))
}

/// What Studio needs: the tools on this Mac, then the pieces of the open repository.
fn requirements_check(app: Desktop, repo: &Repo) -> Result<Vec<Requirement>, String> {
    let mut rows = requirements::check_mac().map_err(text)?;
    if let Some(root) = current(repo)? {
        rows.extend(requirements::check_project(&root, Some(&home(&app)?)).map_err(text)?);
    }
    Ok(rows)
}

fn install_plan(tool_id: String) -> Result<Plan, String> {
    let tool = tool(&tool_id)?;
    Ok(install::plan(tool, &install::env_for(tool)))
}

/// The command of a method, and the folder it runs in: the plugin and the SDD frameworks are
/// set up inside the repo.
fn job_for(repo: &Repo, tool_id: &str, method: &str) -> Result<(String, Option<PathBuf>), String> {
    let tool = tool(tool_id)?;
    let cwd = if tool.in_repo() { Some(root(repo)?) } else { None };
    Ok((install::command_for(tool, method).map_err(text)?, cwd))
}

/// Run one method of a tool's plan, after the PO clicked its button. Each output line is
/// emitted as `install-output`. Returns whether the command succeeded.
fn install_run(app: Desktop, repo: &Repo, job: &Job, tool_id: String, method: String) -> Result<bool, String> {
    let (command, cwd) = job_for(repo, &tool_id, &method)?;
    let log = install::log_path(&home(&app)?);
    let mut child = {
        let mut running = job.0.lock().map_err(|e| e.to_string())?;
        if running.is_some() {
            return Err("another install is still running".to_string());
        }
        let child = install::spawn(&command, cwd.as_deref()).map_err(text)?;
        *running = Some(child.id());
        child
    };
    let emit = |line: &str| {
        // A closed window has nobody to show the line to; the log file still gets it.
        if let Err(e) = app.emit("install-output", line) {
            logs::warn("install", &format!("cannot show a line of output: {e}"));
        }
    };
    let outcome = install::follow(&mut child, &command, &log, emit);
    *job.0.lock().map_err(|e| e.to_string())? = None;
    outcome.map_err(text)
}

fn install_stop(job: &Job) -> Result<(), String> {
    match *job.0.lock().map_err(|e| e.to_string())? {
        Some(pid) => install::stop(pid).map_err(text),
        None => Ok(()),
    }
}

/// Open Terminal on a method's command, or on the tool's own sign-in when no method is given.
/// Returns the command.
fn install_terminal(repo: &Repo, tool_id: String, method: Option<String>) -> Result<String, String> {
    let command = match method {
        Some(method) => {
            let (command, cwd) = job_for(repo, &tool_id, &method)?;
            cwd.map_or(command.clone(), |cwd| format!("cd {} && {command}", install::quote(&cwd)))
        }
        None => install::login_command(tool(&tool_id)?).map_err(text)?.to_string(),
    };
    setup::open_in_terminal(&tool_id, &command).map_err(text)?;
    Ok(command)
}

fn install_log(app: Desktop) -> Result<String, String> {
    Ok(install::log_path(&home(&app)?).to_string_lossy().into_owned())
}

/// Something went wrong in the webview: keep it in Studio's log.
fn log_error(message: String) -> Result<(), String> {
    logs::error("webview", &message);
    Ok(())
}

/// Show Studio's log in Finder. Returns its path, so the app can say where it is.
fn logs_open(app: Desktop) -> Result<String, String> {
    let home = home(&app)?;
    let (dir, log) = (logs::dir(&home), logs::path(&home));
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    // Select the file when there is one; an app that never logged has only the folder.
    let mut open = runner::command(Path::new("open"));
    if log.exists() { open.arg("-R").arg(&log) } else { open.arg(&dir) };
    let status = open.status().map_err(|e| format!("could not run `open`: {e}"))?;
    if !status.success() {
        return Err(format!("could not open {}", dir.display()));
    }
    Ok(log.display().to_string())
}

/// GitHub pages Studio can open for the user.
const LINK_PREFIX: &str = "https://github.com/giolabs/conclave-studio";

/// Open a project page or a public reference linked from Studio.
fn open_link(url: String) -> Result<(), String> {
    let allowed = url == "https://claude.ai/settings/usage"
        || url == "https://github.com/giolabs/sloplens#install"
        || url == "https://www.gub.uy/unidad-reguladora-control-datos-personales/politicas-y-gestion/conoce-tus-derechos"
        || url == LINK_PREFIX || url.strip_prefix(LINK_PREFIX).is_some_and(|rest| rest.starts_with('/'));
    if !allowed {
        return Err(format!("Studio cannot open this URL: {url}"));
    }
    let status = runner::command(Path::new("open")).arg(&url).status().map_err(|e| format!("could not run `open`: {e}"))?;
    if !status.success() {
        return Err(format!("could not open {url}"));
    }
    Ok(())
}

/// The files the open repository still needs, with their content before and after.
fn repair_changes(repo: &Repo) -> Result<Vec<Change>, String> {
    repair::changes(&root(repo)?).map_err(text)
}

/// Write the changes the PO ticked. Nothing is committed.
fn repair_apply(repo: &Repo, ids: Vec<String>) -> Result<Vec<String>, String> {
    repair::apply(&root(repo)?, &ids).map_err(text)
}

fn approve(runs: &Runs, live: &Live, role: Role, request_id: String, approve: bool) -> Result<(), String> {
    let runs = runs_lock(runs)?;
    let run = runs.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    if run.discovery && pending_question(live_lock(live)?.turn(&team::key(role)), &request_id).is_some() {
        return Err("Answer every Discovery question before continuing.".into());
    }
    run.approve(&request_id, approve).map_err(text)
}

fn pending_question<'a>(turn: &'a [Envelope], request: &str) -> Option<&'a [crate::event::Question]> {
    for env in turn.iter().rev() {
        match &env.event {
            BotEvent::TurnCompleted { .. } => return None,
            BotEvent::RequestResolved { request_id } if request_id == request => return None,
            BotEvent::QuestionAsked { request_id, questions } if request_id == request => return Some(questions),
            _ => {}
        }
    }
    None
}

/// The PO's answers to a bot's questions: question text → chosen label(s) or own words.
fn answer_questions(repo: &Repo, runs: &Runs, live: &Live, role: Role, request_id: String, answers: serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    let runs = runs_lock(runs)?;
    let run = runs.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    if run.discovery {
        let root = root(repo)?;
        let replay = live_lock(live)?;
        let Some(questions) = pending_question(replay.turn(&team::key(role)), &request_id).filter(|_| !run.is_finished()) else {
            return Err("This Discovery question is no longer waiting.".into());
        };
        if answers.len() != questions.len() || questions.iter().any(|q| {
            !answers.get(&q.question).and_then(Value::as_str).is_some_and(|answer| !answer.trim().is_empty())
        }) {
            return Err("Answer every Discovery question before continuing.".into());
        }
        discovery::recovery::record_answers(&root, &request_id, answers.clone()).map_err(text)?;
    }
    run.answer_questions(&request_id, answers).map_err(text)
}

/// `--repo <path>`, else the last repo opened, else none (the webview asks for one). Until the
/// first-launch screens are finished nothing is reopened: a fresh install starts empty.
fn initial_repo(dir: &Path, from_args: Option<PathBuf>) -> Result<Option<PathBuf>, String> {
    let last = if onboarding::is_done(dir) && !projects::is_closed(dir) { projects::paths(dir).map_err(text)?.into_iter().next() } else { None };
    Ok(from_args.or(last).filter(|p| p.is_dir()))
}

/// Recompute the board and emit `board` when it changed, or `board-error` when it can't be read.
/// Stops when the window is gone and events can no longer be delivered.
fn watch(app: Desktop) {
    let mut last = None;
    loop {
        std::thread::sleep(POLL);
        let Some(root) = app.0.repo.0.lock().ok().and_then(|r| r.clone()) else { continue };
        let next = (root.clone(), board::snapshot(&root).map_err(text));
        if last.as_ref() == Some(&next) {
            continue;
        }
        if current(&app.0.repo).ok().flatten().as_ref() != Some(&root) {
            continue;
        }
        let sent = match &next.1 {
            Ok(board) => app.emit("board", board),
            Err(message) => app.emit("board-error", message),
        };
        if let Err(e) = sent {
            logs::warn("app", &format!("stopped watching {}: {e}", root.display()));
            return;
        }
        last = Some(next);
    }
}

/// `conclave-studio permission-bridge <socket>`: the MCP server a Claude run starts.
fn permission_bridge(args: &[String]) -> ! {
    let Some(socket) = args.get(2) else {
        eprintln!("usage: conclave-studio {} <socket>", bridge::SUBCOMMAND);
        std::process::exit(2);
    };
    match bridge::serve(Path::new(socket), std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => std::process::exit(0),
        Err(e) => {
            logs::error("bridge", &format!("{e:#}"));
            std::process::exit(1);
        }
    }
}

/// Bots run the user's own `claude` and `codex`, usually installed outside the minimal PATH an
/// app opened from Finder gets. Use the login shell's PATH; without it, runs keep the app's.
fn use_login_shell_path() {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let outcome = runner::login_shell_path(&shell).and_then(runner::set_search_path);
    if let Err(e) = outcome {
        logs::warn("app", &format!("bots use the app's PATH: {e:#}"));
    }
}

/// The bots whose runs quitting would stop.
fn running_bots(app: &Desktop) -> Vec<String> {
    match app.0.runs.0.lock() {
        Ok(runs) => runs.iter().filter(|(_, run)| !run.is_finished()).map(|(role, _)| team::key(*role)).collect(),
        Err(e) => {
            logs::error("app", &format!("run state is poisoned, quitting without asking: {e}"));
            Vec::new()
        }
    }
}

fn quit_message(bots: &[String]) -> String {
    let verb = if bots.len() == 1 { "is" } else { "are" };
    format!("{} {verb} still working. Quitting stops their runs; their last messages are kept, and a conversation can be continued from Bot detail.", bots.join(", "))
}


/// A panic ends the app or one of its threads: leave where and why in the log first.
fn log_panics() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        logs::error("panic", &info.to_string());
        default(info);
    }));
}

pub fn initialize_process() {
    let args: Vec<String> = std::env::args().collect();
    // Started through the `conclave` link: be the command line, not the app.
    if args.first().is_some_and(|argv0| install::invoked_as_conclave(argv0)) {
        std::process::exit(conclave::cli::main().into());
    }
    if args.get(1).map(String::as_str) == Some(bridge::SUBCOMMAND) {
        permission_bridge(&args);
    }
    log_panics();
    logs::info("app", &format!("Conclave Studio {} started", env!("CARGO_PKG_VERSION")));
    use_login_shell_path();
}
