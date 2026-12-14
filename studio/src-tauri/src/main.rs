//! Conclave Studio desktop app (Tauri 2). Opens one repo and keeps the webview's board live.

mod app_update;

use conclave_studio::actions::{self, Planned, Proposal};
use conclave_studio::board::{self, Board};
use conclave_studio::document::{self, DocumentView};
use conclave_studio::inbox::{self, InboxItem};
use conclave_studio::install::{self, Plan, Tool};
use conclave_studio::repair::{self, Change};
use conclave_studio::requirements::{self, Requirement};
use conclave_studio::library;
use conclave_studio::convert;
use conclave_studio::history;
use conclave_studio::logs;
use conclave_studio::models::{self, Choice, CodexModel, PlanPeak, Plans, Template, TeamModels};
use conclave_studio::pipeline::log::studio_dir;
use conclave_studio::replay::{self, Replay};
use conclave_studio::route::Action;
use conclave_studio::onboarding::{self, InitOptions, InitPreview, RepoInfo, ToolCheck};
use conclave::verify::{self, Outcome};
use conclave_studio::bridge;
use conclave_studio::design::{self, DesignBrief, DesignState};
use conclave_studio::discovery::{self, Brief, DiscoveryState};
use conclave_studio::dispatch;
use conclave_studio::event::{BotEvent, Envelope};
use conclave_studio::pipeline::Role;
use conclave_studio::projects::{self, Project};
use conclave_studio::runner::{self, RunHandle};
use conclave_studio::setup::{self, RuntimeCheck};
use conclave_studio::team::{self, BotDef};
use conclave_studio::worktree::{self, Worktree};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// How often the board is recomputed. SPEC-0004 asks for updates within about a second.
const POLL: Duration = Duration::from_millis(800);

#[derive(Default)]
struct Repo(Mutex<Option<PathBuf>>);

fn current(repo: &State<Repo>) -> Result<Option<PathBuf>, String> {
    repo.0.lock().map(|r| r.clone()).map_err(|e| format!("repo state is poisoned: {e}"))
}

#[tauri::command]
fn repo_path(repo: State<Repo>) -> Result<Option<String>, String> {
    Ok(current(&repo)?.map(|p| p.display().to_string()))
}

/// Open a repository, or switch to another one. Bots run on the repository they were started
/// in, so switching waits until none is running.
#[tauri::command(async)]
fn open_repo(app: AppHandle, repo: State<Repo>, runs: State<Runs>, live: State<Live>, path: String) -> Result<Board, String> {
    let root = PathBuf::from(&path);
    let switching = current(&repo)?.is_some_and(|open| open != root);
    if switching && runs_lock(&runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: stop them before you switch".to_string());
    }
    let snapshot = board::snapshot(&root).map_err(|e| format!("{e:#}"))?;
    let dir = data_dir(&app)?;
    projects::remember(&dir, &root).map_err(|e| format!("cannot remember {path}: {e:#}"))?;
    projects::set_closed(&dir, false).map_err(text)?;
    if current(&repo)?.as_ref() != Some(&root) {
        *live_lock(&live)? = kept_turns(&root);
    }
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = Some(root);
    Ok(snapshot)
}

/// Set the open repository up for conclave: the config (with the PO's choices, or what
/// `conclave init --yes` picks), the document folders and the six bot definitions. Runs
/// only from the PO's click.
#[tauri::command(async)]
fn init_repo(repo: State<Repo>, options: Option<InitOptions>) -> Result<Board, String> {
    let root = root(&repo)?;
    onboarding::init(&root, options.unwrap_or_default()).map_err(|e| format!("cannot set up conclave: {e:#}"))?;
    board::snapshot(&root).map_err(|e| format!("{e:#}"))
}

/// The setup wizard's live preview of these answers. Writes nothing.
#[tauri::command(async)]
fn init_preview(repo: State<Repo>, options: InitOptions) -> Result<InitPreview, String> {
    onboarding::preview(&root(&repo)?, options).map_err(|e| format!("{e:#}"))
}

/// What the first-launch screens need to start: whether they were finished before, the
/// app's version and the repositories an earlier install remembered.
#[derive(serde::Serialize)]
struct OnboardingState {
    done: bool,
    version: &'static str,
    previous: Vec<Project>,
}

#[tauri::command]
fn onboarding_state(app: AppHandle) -> Result<OnboardingState, String> {
    let dir = data_dir(&app)?;
    Ok(OnboardingState { done: onboarding::is_done(&dir), version: env!("CARGO_PKG_VERSION"), previous: projects::list(&dir).map_err(text)? })
}

/// git and gh, next to the runtimes. Runs the tools, so it is async.
#[tauri::command]
async fn onboarding_tools() -> Result<Vec<ToolCheck>, String> {
    Ok(onboarding::check_tools())
}

/// Look at a folder before opening it: git, stack, and whether conclave is set up.
#[tauri::command(async)]
fn repo_inspect(path: String) -> Result<RepoInfo, String> {
    onboarding::inspect(Path::new(&path)).map_err(|e| format!("{e:#}"))
}

/// End the first-launch screens. Unless `import_previous`, only the open repository stays
/// in the list. Returns the list as it is now.
#[tauri::command]
fn onboarding_finish(app: AppHandle, repo: State<Repo>, import_previous: bool) -> Result<Vec<Project>, String> {
    let dir = data_dir(&app)?;
    onboarding::finish(&dir, current(&repo)?.as_deref(), import_previous).map_err(|e| format!("{e:#}"))?;
    projects::list(&dir).map_err(text)
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| format!("cannot find Studio's data folder: {e}"))
}

/// The repositories opened before, most recent first.
#[tauri::command]
fn repo_list(app: AppHandle) -> Result<Vec<Project>, String> {
    projects::list(&data_dir(&app)?).map_err(text)
}

/// Close the open repository and go back to the picker; the next launch starts there too.
/// Refused while bots run in it, like switching.
#[tauri::command]
fn repo_close(app: AppHandle, repo: State<Repo>, runs: State<Runs>, live: State<Live>) -> Result<Vec<Project>, String> {
    if runs_lock(&runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: stop them before you close it".to_string());
    }
    let dir = data_dir(&app)?;
    projects::set_closed(&dir, true).map_err(text)?;
    *live_lock(&live)? = Replay::default();
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = None;
    projects::list(&dir).map_err(text)
}

/// Take a repository off the list. Its files stay as they are.
#[tauri::command]
fn repo_forget(app: AppHandle, path: String) -> Result<Vec<Project>, String> {
    let dir = data_dir(&app)?;
    projects::forget(&dir, Path::new(&path)).map_err(text)?;
    projects::list(&dir).map_err(text)
}

#[tauri::command(async)]
fn board_snapshot(repo: State<Repo>) -> Result<Option<Board>, String> {
    match current(&repo)? {
        Some(root) => board::snapshot(&root).map(Some).map_err(|e| format!("{e:#}")),
        None => Ok(None),
    }
}

fn root(repo: &State<Repo>) -> Result<PathBuf, String> {
    current(repo)?.ok_or_else(|| "open a repository first".to_string())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn text(e: anyhow::Error) -> String {
    format!("{e:#}")
}

#[tauri::command(async)]
fn inbox_items(repo: State<Repo>) -> Result<Vec<InboxItem>, String> {
    inbox::inbox(&root(&repo)?).map_err(text)
}

/// The open project's document formats and what converting them would write.
#[tauri::command(async)]
fn convert_scan(repo: State<Repo>) -> Result<convert::Scan, String> {
    convert::scan(&root(&repo)?).map_err(text)
}

/// "Don't ask again" for converting the open project.
#[tauri::command]
fn convert_dismiss(repo: State<Repo>) -> Result<(), String> {
    convert::dismiss(&root(&repo)?).map_err(text)
}

/// Close the project at `path`, convert its documents with `convert-progress` events, and
/// leave it closed: the webview reopens it, which is the last step the PO sees.
#[tauri::command(async)]
fn convert_run(app: AppHandle, repo: State<Repo>, runs: State<Runs>, live: State<Live>, path: String) -> Result<convert::Progress, String> {
    if runs_lock(&runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: let them finish or stop them before you convert".to_string());
    }
    *live_lock(&live)? = Replay::default();
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = None;
    let mut emit = |p: convert::Progress| {
        if let Err(e) = app.emit("convert-progress", &p) {
            logs::warn("convert", &format!("cannot report progress: {e}"));
        }
    };
    convert::run(Path::new(&path), &mut emit).map_err(text)
}

#[tauri::command(async)]
fn document_view(repo: State<Repo>, id: String) -> Result<DocumentView, String> {
    document::view(&root(&repo)?, &id).map_err(text)
}

#[tauri::command]
fn document_diff(repo: State<Repo>, path: String, commit: String) -> Result<String, String> {
    document::diff(&root(&repo)?, &path, &commit).map_err(text)
}

#[tauri::command(async)]
fn documents(repo: State<Repo>) -> Result<Vec<library::DocRow>, String> {
    library::documents(&root(&repo)?).map_err(text)
}

#[tauri::command(async)]
fn search(repo: State<Repo>, query: String) -> Result<Vec<library::SearchHit>, String> {
    library::search(&root(&repo)?, &query, 20).map_err(text)
}

#[tauri::command]
fn answer_question(repo: State<Repo>, id: String, line: usize, key: char, note: Option<String>) -> Result<(), String> {
    inbox::answer(&root(&repo)?, &id, line, key, note.as_deref(), now_ms()).map_err(text)
}

/// Resolve an assumption marked `[?]`, or an empty `applies_to`, with what the PO wrote.
#[tauri::command]
fn resolve_grey_zone(repo: State<Repo>, id: String, line: usize, field: Option<String>, text: String) -> Result<(), String> {
    inbox::resolve(&root(&repo)?, &id, line, field.as_deref(), &text, now_ms()).map_err(self::text)
}

/// Answer a grey zone that has no options with the PO's own words.
#[tauri::command]
fn answer_in_words(repo: State<Repo>, id: String, line: usize, words: String) -> Result<(), String> {
    inbox::answer_in_words(&root(&repo)?, &id, line, &words, now_ms()).map_err(text)
}

#[tauri::command]
fn request_changes(repo: State<Repo>, id: String, note: String) -> Result<(), String> {
    inbox::request_changes(&root(&repo)?, &id, &note, now_ms()).map(|_| ()).map_err(text)
}

#[tauri::command]
fn run_check(repo: State<Repo>, id: String) -> Result<Vec<Outcome>, String> {
    let root = root(&repo)?;
    let idx = conclave::index::Index::build(&root).map_err(text)?;
    verify::run(&root, inbox::find(&idx, &id).map_err(text)?).map_err(text)
}

/// Accept only after the PO confirms in a native dialog (R-0003-5). The webview can ask, but it
/// can't skip the dialog: it is shown here, in the backend. Returns the new status, or None
/// when the PO cancels.
#[tauri::command]
async fn accept(app: AppHandle, repo: State<'_, Repo>, id: String) -> Result<Option<String>, String> {
    let root = root(&repo)?;
    let confirmed = app
        .dialog()
        .message(format!("Accept {id}? It is written to the repo as your decision. An accepted ADR becomes version 1.0.0 and immutable; to change it, write a new ADR."))
        .title(format!("Accept {id}"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(format!("Accept {id}"), "Cancel".into()))
        .blocking_show();
    if !confirmed {
        return Ok(None);
    }
    inbox::accept(&root, &id, now_ms()).map(|s| Some(s.to_string())).map_err(text)
}

/// The bots running now, one run per bot at a time.
#[derive(Default)]
struct Runs(Mutex<HashMap<Role, RunHandle>>);

fn runs_lock<'a>(runs: &'a State<'a, Runs>) -> Result<std::sync::MutexGuard<'a, HashMap<Role, RunHandle>>, String> {
    runs.0.lock().map_err(|e| format!("run state is poisoned: {e}"))
}

#[tauri::command]
fn team_list(repo: State<Repo>) -> Result<Vec<BotDef>, String> {
    team::load_all(&root(&repo)?).map_err(text)
}

#[tauri::command]
fn team_save(repo: State<Repo>, def: BotDef) -> Result<BotDef, String> {
    let root = root(&repo)?;
    // A bad `handles` or `owns` would break routing for the whole team (ADR-0005).
    team::profile(&def, &actions::areas(&root).map_err(text)?).map_err(text)?;
    team::save(&root, &def).map_err(text)
}

#[tauri::command]
fn worktrees(repo: State<Repo>) -> Result<Vec<Worktree>, String> {
    worktree::list(&root(&repo)?).map_err(text)
}

#[tauri::command]
fn worktree_remove(repo: State<Repo>, role: Role, task: String) -> Result<(), String> {
    worktree::remove(&root(&repo)?, role, &task).map_err(text)
}

/// What the bots' current turns reported, for a webview that loads again.
#[derive(Default)]
struct Live(Mutex<Replay>);

/// The plan usage the runs reported, for the usage guard.
#[derive(Default)]
struct PlanState(Mutex<Plans>);

fn plans_lock<'a>(plans: &'a State<'a, PlanState>) -> Result<std::sync::MutexGuard<'a, Plans>, String> {
    plans.0.lock().map_err(|e| format!("plan usage state is poisoned: {e}"))
}

fn live_lock<'a>(live: &'a State<'a, Live>) -> Result<std::sync::MutexGuard<'a, Replay>, String> {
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
#[tauri::command]
fn bot_replay(live: State<Live>) -> Result<Vec<Envelope>, String> {
    Ok(live_lock(&live)?.events())
}

/// How many conversation entries the webview gets: the newest, across every bot.
const HISTORY_SHOWN: usize = 2000;

/// What every bot of the open repository said and did, oldest first, for the live feed and
/// Bot detail. It outlives turns, restarts and quitting the app.
#[tauri::command(async)]
fn bot_history(repo: State<Repo>) -> Result<Vec<history::Entry>, String> {
    let root = root(&repo)?;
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
fn deliver(app: &AppHandle, root: &Path, runtime: team::Runtime, env: &Envelope) {
    log_event(env);
    if let BotEvent::PlanUsage { .. } = env.event {
        match app.state::<PlanState>().0.lock() {
            Ok(mut plans) => plans.record(runtime, env),
            Err(e) => logs::error("app", &format!("plan usage state is poisoned, the usage guard misses this report: {e}")),
        }
    }
    let kept = studio_dir(root).and_then(|dir| history::append(&dir, env, now_ms()));
    if let Err(e) = kept {
        logs::warn("app", &format!("{}'s conversation history misses an event: {e:#}", env.bot));
    }
    match app.state::<Live>().0.lock() {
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
    if let (true, Some(task)) = (ok, task)
        && let Err(e) = dispatch::finished(root, task, now_ms())
    {
        out.push(BotEvent::Warning { message: format!("{task} stays where it is: {e:#}") });
    }
    out
}

/// Send every event to the webview. When the turn ends, the run's proposals come first.
fn emitter(app: AppHandle, root: PathBuf, runtime: team::Runtime, role: Role, task: Option<String>) -> impl FnMut(Envelope) + Send + 'static {
    move |env: Envelope| {
        let extra = match env.event {
            BotEvent::TurnCompleted { ok, .. } => turn_end(&root, role, task.as_deref(), ok),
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
fn bot_for_run(app: &AppHandle, root: &Path, role: Role) -> Result<BotDef, String> {
    let def = team::load(root, role).map_err(text)?;
    let settings = models::load(root).map_err(text)?;
    let guarding = plans_lock(&app.state::<PlanState>())?.guarding(&settings.guard, now_ms());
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
#[tauri::command]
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

fn launch(app: AppHandle, runs: &State<Runs>, root: PathBuf, spec: runner::RunSpec, task: Option<String>) -> Result<(), String> {
    let mut live = runs_lock(runs)?;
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
    let run = runner::start(spec, emitter(app, root, runtime, role, task));
    live.insert(role, run);
    Ok(())
}

/// The PO hands a ready task to a coding bot: worktree, handoffs, then the run (BR-4). A story
/// of the repo's own plugin (`FS-005`) has no handoffs: it runs as a routed action with that bot.
#[tauri::command]
fn assign_task(app: AppHandle, repo: State<Repo>, runs: State<Runs>, task: String, role: Role) -> Result<(), String> {
    let root = root(&repo)?;
    if !task.contains(" · T") {
        let board = board::snapshot(&root).map_err(text)?;
        let card = board.cards.iter().find(|c| c.id == task).ok_or_else(|| format!("{task} is not on the board"))?;
        let action = actions::task_action(card);
        let routing = actions::Routing::load(&root, board).map_err(text)?;
        let decided = actions::decide(&root, &routing, &action, Some(role), false, now_ms()).map_err(text)?;
        return run_decided(app, &runs, root, &decided, &action).map(|_| ());
    }
    let def = bot_for_run(&app, &root, role)?;
    let prompt = dispatch::task_prompt(&root, &task).map_err(text)?;
    if runs_lock(&runs)?.get(&role).is_some_and(|r| !r.is_finished()) {
        return Err(format!("{} is already running; stop it first", team::key(role)));
    }
    let wt = dispatch::assign(&root, &task, role, now_ms()).map_err(text)?;
    let spec = prepare(&root, &def, Path::new(&wt.path), &prompt)?;
    launch(app, &runs, root, spec, Some(task))
}

/// Every markdown file of the open repo, grouped by whether Studio reads it, and whether the
/// repo says enough to plan without a discovery.
#[tauri::command(async)]
fn doc_map(repo: State<Repo>) -> Result<conclave::docmap::DocMap, String> {
    conclave::docmap::map(&root(&repo)?).map_err(text)
}

/// The folder new projects go in by default.
#[tauri::command]
fn projects_dir() -> Result<String, String> {
    Ok(discovery::projects_dir().map_err(text)?.to_string_lossy().into_owned())
}

/// A new project folder for an idea with no code yet. Returns its path, to open next.
#[tauri::command(async)]
fn project_create(parent: String, name: String, git_init: bool) -> Result<String, String> {
    let dir = discovery::create_project(Path::new(&parent), &name, git_init).map_err(text)?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Start the PM on a discovery with the PO's brief. A repo with no conclave config gets the
/// defaults first, since the discovery writes an idea and ADRs.
#[tauri::command]
fn discovery_start(app: AppHandle, repo: State<Repo>, runs: State<Runs>, brief: Brief) -> Result<(), String> {
    let root = root(&repo)?;
    let prompt = discovery::prompt(&root, &brief).map_err(text)?;
    if runs_lock(&runs)?.get(&Role::Pm).is_some_and(|r| !r.is_finished()) {
        return Err("the PM is already running; stop it first".to_string());
    }
    if discovery::ensure_setup(&root, &brief.lang).map_err(text)? {
        logs::info("app", &format!("discovery: set up conclave with defaults in {}", root.display()));
    }
    let def = discovery::for_questions(bot_for_run(&app, &root, Role::Pm)?);
    let spec = prepare(&root, &def, &root, &prompt)?;
    launch(app, &runs, root, spec, None)
}

/// Start the Designer on the design of a repo that has its product documents.
#[tauri::command]
fn design_start(app: AppHandle, repo: State<Repo>, runs: State<Runs>, brief: DesignBrief) -> Result<(), String> {
    let root = root(&repo)?;
    let prompt = design::prompt(&brief).map_err(text)?;
    if runs_lock(&runs)?.get(&Role::Designer).is_some_and(|r| !r.is_finished()) {
        return Err("the Designer is already running; stop it first".to_string());
    }
    let def = discovery::for_questions(bot_for_run(&app, &root, Role::Designer)?);
    let spec = prepare(&root, &def, &root, &prompt)?;
    launch(app, &runs, root, spec, None)
}

/// Pick the Designer's design run up where it stopped, in the same conversation.
#[tauri::command]
fn design_continue(app: AppHandle, repo: State<Repo>, runs: State<Runs>, live: State<Live>) -> Result<(), String> {
    let session = live_lock(&live)?.session(&team::key(Role::Designer)).ok_or_else(|| "the Designer has no conversation to continue".to_string())?;
    let root = root(&repo)?;
    let def = discovery::for_questions(bot_for_run(&app, &root, Role::Designer)?);
    let mut spec = prepare(&root, &def, &root, "Continue the design where you left off.")?;
    runner::resume(&mut spec, &session).map_err(text)?;
    launch(app, &runs, root, spec, None)
}

/// A screen's prompt, to copy.
#[tauri::command(async)]
fn design_prompt(repo: State<Repo>, path: String) -> Result<String, String> {
    design::prompt_text(&root(&repo)?, &path).map_err(text)
}

/// Whether Pencil is on this Mac, for the design brief.
#[tauri::command]
fn design_tools() -> design::Tools {
    design::tools()
}

/// What the design has written and drawn so far.
#[tauri::command(async)]
fn design_state(repo: State<Repo>) -> Result<DesignState, String> {
    design::state(&root(&repo)?).map_err(text)
}

/// A screen the Designer exported to the repo, as a data URL.
#[tauri::command(async)]
fn design_image(repo: State<Repo>, path: String) -> Result<String, String> {
    design::image(&root(&repo)?, &path).map_err(text)
}

/// What the discovery has written so far.
#[tauri::command(async)]
fn discovery_state(repo: State<Repo>) -> Result<DiscoveryState, String> {
    discovery::state(&root(&repo)?).map_err(text)
}

/// The next actions with the bot Studio would send each one to (ADR-0005): what the bots
/// proposed, through the `next` tool or as commands in their replies, and the tasks that wait.
#[tauri::command]
fn next_actions(repo: State<Repo>, proposals: Vec<Proposal>) -> Result<Vec<Planned>, String> {
    let root = root(&repo)?;
    let routing = actions::Routing::load(&root, board::snapshot(&root).map_err(text)?).map_err(text)?;
    Ok(actions::plan(&routing, &proposals))
}

/// Where the decided run works and what it is told. A conclave task waiting for the PO goes
/// through the handoffs (BR-4); other coding work gets a worktree named after its artifact.
fn workplace(root: &Path, decided: &actions::Decided, action: &Action) -> Result<(PathBuf, String, Option<String>), String> {
    let role = decided.entry.bot;
    if let Some(task) = &decided.task {
        let prompt = dispatch::task_prompt(root, task).map_err(text)?;
        let wt = dispatch::assign(root, task, role, now_ms()).map_err(text)?;
        return Ok((PathBuf::from(wt.path), prompt, Some(task.clone())));
    }
    let cwd = match &decided.entry.worktree {
        Some(label) => PathBuf::from(worktree::ensure(root, role, label).map_err(text)?.path),
        None => root.to_path_buf(),
    };
    Ok((cwd, actions::prompt(action), None))
}

/// Run a next action with the bot its route names, or the one the PO picked, and log it
/// (R-0005-5). `remember` saves the PO's pick for this kind of action and area.
#[tauri::command]
fn dispatch_action(app: AppHandle, repo: State<Repo>, runs: State<Runs>, action: Action, runner: Option<Role>, remember: bool) -> Result<Role, String> {
    let root = root(&repo)?;
    let routing = actions::Routing::load(&root, board::snapshot(&root).map_err(text)?).map_err(text)?;
    let decided = actions::decide(&root, &routing, &action, runner, remember, now_ms()).map_err(text)?;
    run_decided(app, &runs, root, &decided, &action)
}

/// Start the run a dispatch decided, and log it (R-0005-5).
fn run_decided(app: AppHandle, runs: &State<Runs>, root: PathBuf, decided: &actions::Decided, action: &Action) -> Result<Role, String> {
    let role = decided.entry.bot;
    if runs_lock(runs)?.get(&role).is_some_and(|r| !r.is_finished()) {
        return Err(format!("{} is already running; stop it first", team::key(role)));
    }
    let def = bot_for_run(&app, &root, role)?;
    let (cwd, prompt, task) = workplace(&root, decided, action)?;
    actions::log(&root, &decided.entry).map_err(text)?;
    let spec = prepare(&root, &def, &cwd, &prompt)?;
    launch(app, runs, root, spec, task)?;
    Ok(role)
}

/// Run a bot on the repo itself with the PO's words (the PM writing an idea, the Tech Lead
/// revising an ADR). Bots that write code only run through `assign_task` (R-0003-7).
#[tauri::command]
fn run_bot(app: AppHandle, repo: State<Repo>, runs: State<Runs>, role: Role, prompt: String, asked: Option<history::Asked>) -> Result<(), String> {
    if role.implements_tasks() || role == Role::Po {
        return Err(format!("{} works on tasks: assign it one from the board", team::key(role)));
    }
    let root = root(&repo)?;
    let def = bot_for_run(&app, &root, role)?;
    let spec = prepare(&root, &def, &root, &prompt)?;
    let asked = asked.unwrap_or(history::Asked { text: prompt, about: None });
    record_ask(&app, &root, role, asked)?;
    launch(app, &runs, root, spec, None)
}

/// Keep what the PO asked in the bot's conversation and show it in the open window.
fn record_ask(app: &AppHandle, root: &Path, role: Role, asked: history::Asked) -> Result<(), String> {
    let studio = studio_dir(root).map_err(text)?;
    let entry = history::ask(&studio, &team::key(role), asked, now_ms()).map_err(text)?;
    app.emit("bot-asked", &entry).map_err(|e| format!("cannot show the question in the window: {e}"))
}

/// Continue a bot's last Claude Code session with the PO's words, for a run that Studio's
/// closing cut off. Like `run_bot`, only for bots that don't write code.
#[tauri::command]
fn continue_bot(app: AppHandle, repo: State<Repo>, runs: State<Runs>, live: State<Live>, role: Role, prompt: String) -> Result<(), String> {
    if role.implements_tasks() || role == Role::Po {
        return Err(format!("{} works on tasks: assign it one from the board", team::key(role)));
    }
    let session = live_lock(&live)?.session(&team::key(role)).ok_or_else(|| format!("{} has no conversation to continue", team::key(role)))?;
    let root = root(&repo)?;
    let def = bot_for_run(&app, &root, role)?;
    let mut spec = prepare(&root, &def, &root, &prompt)?;
    runner::resume(&mut spec, &session).map_err(text)?;
    launch(app, &runs, root, spec, None)
}

#[tauri::command]
fn stop_bot(runs: State<Runs>, role: Role) -> Result<(), String> {
    let live = runs_lock(&runs)?;
    let run = live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    run.stop().map_err(text)
}

/// Pause or resume one bot, or every running bot when `role` is not given.
#[tauri::command]
fn set_paused(runs: State<Runs>, role: Option<Role>, paused: bool) -> Result<(), String> {
    let live = runs_lock(&runs)?;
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

#[tauri::command]
fn team_models(repo: State<Repo>, plans: State<PlanState>) -> Result<ModelsView, String> {
    models_view(&root(&repo)?, &*plans_lock(&plans)?)
}

/// Put every bot on a template; each bot's file is rewritten.
#[tauri::command]
fn team_use_template(repo: State<Repo>, plans: State<PlanState>, template: Template) -> Result<ModelsView, String> {
    let root = root(&repo)?;
    models::use_template(&root, template).map_err(text)?;
    models_view(&root, &*plans_lock(&plans)?)
}

/// Save the team model switch and the usage guard.
#[tauri::command]
fn team_models_save(repo: State<Repo>, plans: State<PlanState>, settings: TeamModels) -> Result<ModelsView, String> {
    let root = root(&repo)?;
    models::save(&root, &settings).map_err(text)?;
    models_view(&root, &*plans_lock(&plans)?)
}

/// The PO keeps full models: the guard stays out until the limit that triggered it resets.
#[tauri::command]
fn guard_keep_full(repo: State<Repo>, plans: State<PlanState>) -> Result<ModelsView, String> {
    let root = root(&repo)?;
    let mut plans = plans_lock(&plans)?;
    let settings = models::load(&root).map_err(text)?;
    let now = now_ms();
    if let Some(peak) = plans.guarding(&settings.guard, now) {
        // Without a reset time, keep full models for one 5-hour window.
        plans.kept_until_ms = Some(peak.resets_at_ms.unwrap_or(now + 5 * 3_600_000));
    }
    models_view(&root, &plans)
}

/// The models `codex app-server` offers the signed-in account. Starts Codex, so it is async.
#[tauri::command]
async fn codex_model_list() -> Result<Vec<CodexModel>, String> {
    models::codex_models(Path::new(team::Runtime::Codex.program())).map_err(text)
}

/// Whether `claude` and `codex` are installed and signed in. Runs the CLIs, so it is async.
#[tauri::command]
async fn setup_check() -> Result<Vec<RuntimeCheck>, String> {
    Ok(setup::check_all())
}

/// Open Terminal on the runtime's install or login command. The CLI signs the user in;
/// Studio only starts it.
#[tauri::command]
async fn setup_fix(runtime: team::Runtime) -> Result<Option<String>, String> {
    setup::fix_in_terminal(runtime).map_err(text)
}

/// The install or update that is running, if any: one at a time.
#[derive(Default)]
struct Job(Mutex<Option<u32>>);

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().home_dir().map_err(|e| format!("no home folder: {e}"))
}

fn tool(id: &str) -> Result<Tool, String> {
    requirements::tool(id).ok_or_else(|| format!("unknown tool `{id}`"))
}

/// What Studio needs: the tools on this Mac, then the pieces of the open repository.
#[tauri::command(async)]
fn requirements_check(app: AppHandle, repo: State<Repo>) -> Result<Vec<Requirement>, String> {
    let mut rows = requirements::check_mac().map_err(text)?;
    if let Some(root) = current(&repo)? {
        rows.extend(requirements::check_project(&root, Some(&home(&app)?)).map_err(text)?);
    }
    Ok(rows)
}

#[tauri::command(async)]
fn install_plan(tool_id: String) -> Result<Plan, String> {
    let tool = tool(&tool_id)?;
    Ok(install::plan(tool, &install::env_for(tool)))
}

/// The command of a method, and the folder it runs in: the plugin and the SDD frameworks are
/// set up inside the repo.
fn job_for(repo: &State<Repo>, tool_id: &str, method: &str) -> Result<(String, Option<PathBuf>), String> {
    let tool = tool(tool_id)?;
    let cwd = if tool.in_repo() { Some(root(repo)?) } else { None };
    Ok((install::command_for(tool, method).map_err(text)?, cwd))
}

/// Run one method of a tool's plan, after the PO clicked its button. Each output line is
/// emitted as `install-output`. Returns whether the command succeeded.
#[tauri::command(async)]
fn install_run(app: AppHandle, repo: State<Repo>, job: State<Job>, tool_id: String, method: String) -> Result<bool, String> {
    let (command, cwd) = job_for(&repo, &tool_id, &method)?;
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

#[tauri::command]
fn install_stop(job: State<Job>) -> Result<(), String> {
    match *job.0.lock().map_err(|e| e.to_string())? {
        Some(pid) => install::stop(pid).map_err(text),
        None => Ok(()),
    }
}

/// Open Terminal on a method's command, or on the tool's own sign-in when no method is given.
/// Returns the command.
#[tauri::command(async)]
fn install_terminal(repo: State<Repo>, tool_id: String, method: Option<String>) -> Result<String, String> {
    let command = match method {
        Some(method) => {
            let (command, cwd) = job_for(&repo, &tool_id, &method)?;
            cwd.map_or(command.clone(), |cwd| format!("cd {} && {command}", install::quote(&cwd)))
        }
        None => install::login_command(tool(&tool_id)?).map_err(text)?.to_string(),
    };
    setup::open_in_terminal(&tool_id, &command).map_err(text)?;
    Ok(command)
}

#[tauri::command]
fn install_log(app: AppHandle) -> Result<String, String> {
    Ok(install::log_path(&home(&app)?).to_string_lossy().into_owned())
}

/// Something went wrong in the webview: keep it in Studio's log.
#[tauri::command]
fn log_error(message: String) {
    logs::error("webview", &message);
}

/// Show Studio's log in Finder. Returns its path, so the app can say where it is.
#[tauri::command(async)]
fn logs_open(app: AppHandle) -> Result<String, String> {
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

/// Where Studio may send the browser: the project's own pages on GitHub, nothing else.
const LINK_PREFIX: &str = "https://github.com/giolabs/conclave-studio";

/// Open one of the project's pages, such as the notes of this release, in the browser.
#[tauri::command(async)]
fn open_link(url: String) -> Result<(), String> {
    let allowed = url == LINK_PREFIX || url.strip_prefix(LINK_PREFIX).is_some_and(|rest| rest.starts_with('/'));
    if !allowed {
        return Err(format!("Studio only opens pages under {LINK_PREFIX}, not {url}"));
    }
    let status = runner::command(Path::new("open")).arg(&url).status().map_err(|e| format!("could not run `open`: {e}"))?;
    if !status.success() {
        return Err(format!("could not open {url}"));
    }
    Ok(())
}

/// The files the open repository still needs, with their content before and after.
#[tauri::command(async)]
fn repair_changes(repo: State<Repo>) -> Result<Vec<Change>, String> {
    repair::changes(&root(&repo)?).map_err(text)
}

/// Write the changes the PO ticked. Nothing is committed.
#[tauri::command(async)]
fn repair_apply(repo: State<Repo>, ids: Vec<String>) -> Result<Vec<String>, String> {
    repair::apply(&root(&repo)?, &ids).map_err(text)
}

#[tauri::command]
fn approve(runs: State<Runs>, role: Role, request_id: String, approve: bool) -> Result<(), String> {
    let live = runs_lock(&runs)?;
    let run = live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    run.approve(&request_id, approve).map_err(text)
}

/// The PO's answers to a bot's questions: question text → chosen label(s) or own words.
#[tauri::command]
fn answer_questions(runs: State<Runs>, role: Role, request_id: String, answers: serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    let live = runs_lock(&runs)?;
    let run = live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    run.answer_questions(&request_id, answers).map_err(text)
}

/// `--repo <path>`, else the last repo opened, else none (the webview asks for one). Until the
/// first-launch screens are finished nothing is reopened: a fresh install starts empty.
fn initial_repo(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let args: Vec<String> = std::env::args().collect();
    let from_args = args.windows(2).find(|w| w[0] == "--repo").map(|w| PathBuf::from(&w[1]));
    let dir = data_dir(app)?;
    let last = if onboarding::is_done(&dir) && !projects::is_closed(&dir) { projects::paths(&dir).map_err(text)?.into_iter().next() } else { None };
    Ok(from_args.or(last).filter(|p| p.is_dir()))
}

/// Recompute the board and emit `board` when it changed, or `board-error` when it can't be read.
/// Stops when the window is gone and events can no longer be delivered.
fn watch(app: AppHandle) {
    let mut last: Option<Result<serde_json::Value, String>> = None;
    loop {
        std::thread::sleep(POLL);
        let Some(root) = app.state::<Repo>().0.lock().ok().and_then(|r| r.clone()) else { continue };
        let next = board::snapshot(&root).map_err(|e| format!("{e:#}")).and_then(|b| serde_json::to_value(b).map_err(|e| e.to_string()));
        if last.as_ref() == Some(&next) {
            continue;
        }
        let sent = match &next {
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
fn running_bots(app: &AppHandle) -> Vec<String> {
    match app.state::<Runs>().0.lock() {
        Ok(runs) => runs.iter().filter(|(_, run)| !run.is_finished()).map(|(role, _)| team::key(*role)).collect(),
        Err(e) => {
            logs::error("app", &format!("run state is poisoned, quitting without asking: {e}"));
            Vec::new()
        }
    }
}

/// Quitting stops every bot run. Ask first when one is working; `app.exit` from the answer
/// is not asked again.
fn confirm_quit(app: &AppHandle, bots: &[String]) {
    let handle = app.clone();
    app.dialog()
        .message(format!("{} still working. Quitting stops their runs; their last messages are kept, and a conversation can be continued from Bot detail.", bots.join(", ") + if bots.len() == 1 { " is" } else { " are" }))
        .title("Quit Conclave Studio?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Quit".into(), "Keep working".into()))
        .show(move |quit| {
            if quit {
                handle.exit(0);
            }
        });
}

/// A close or quit the PO asked for, held while bots work.
fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    let asked = match &event {
        tauri::RunEvent::ExitRequested { code: None, api, .. } => {
            let bots = running_bots(app);
            if bots.is_empty() && app_update::install_on_quit(app) {
                api.prevent_exit();
            }
            (!bots.is_empty()).then(|| {
                api.prevent_exit();
                bots
            })
        }
        tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::CloseRequested { api, .. }, .. } => {
            let bots = running_bots(app);
            (!bots.is_empty()).then(|| {
                api.prevent_close();
                bots
            })
        }
        _ => None,
    };
    if let Some(bots) = asked {
        confirm_quit(app, &bots);
    }
}

/// A panic ends the app or one of its threads: leave where and why in the log first.
fn log_panics() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        logs::error("panic", &info.to_string());
        default(info);
    }));
}

fn main() {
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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_update::Pending::default())
        .plugin(tauri_plugin_notification::init())
        .manage(Repo::default())
        .manage(Runs::default())
        .manage(Job::default())
        .manage(Live::default())
        .manage(PlanState::default())
        .setup(|app| {
            let handle = app.handle().clone();
            app.manage(app_update::prepare_data(&handle));
            let opened = initial_repo(&handle)?;
            if let Some(root) = &opened {
                *app.state::<Live>().0.lock().map_err(|e| e.to_string())? = kept_turns(root);
            }
            *app.state::<Repo>().0.lock().map_err(|e| e.to_string())? = opened;
            app_update::add_menu_item(&handle)?;
            app_update::watch(handle.clone());
            app_update::install_when_idle(handle.clone());
            std::thread::spawn(move || watch(handle));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            repo_path,
            open_repo,
            init_repo,
            init_preview,
            onboarding_state,
            onboarding_tools,
            repo_inspect,
            onboarding_finish,
            repo_list,
            repo_close,
            repo_forget,
            board_snapshot,
            inbox_items,
            document_view,
            convert_scan,
            convert_dismiss,
            convert_run,
            document_diff,
            documents,
            search,
            answer_question,
            answer_in_words,
            resolve_grey_zone,
            request_changes,
            run_check,
            accept,
            team_list,
            team_save,
            team_models,
            team_use_template,
            team_models_save,
            guard_keep_full,
            codex_model_list,
            worktrees,
            worktree_remove,
            assign_task,
            next_actions,
            dispatch_action,
            run_bot,
            stop_bot,
            set_paused,
            setup_check,
            setup_fix,
            requirements_check,
            install_plan,
            install_run,
            install_stop,
            install_terminal,
            install_log,
            repair_changes,
            repair_apply,
            bot_replay,
            bot_history,
            set_ui_language,
            log_error,
            logs_open,
            open_link,
            approve,
            answer_questions,
            continue_bot,
            doc_map,
            projects_dir,
            project_create,
            discovery_start,
            discovery_state,
            design_start,
            design_state,
            design_image,
            design_tools,
            design_prompt,
            design_continue,
            app_update::update_status,
            app_update::update_check,
            app_update::update_install,
            app_update::update_on_quit,
            app_update::update_when_idle,
            app_update::update_self_check
        ])
        .build(tauri::generate_context!())
        .expect("error while building Conclave Studio")
        .run(on_run_event);
}
