//! Conclave Studio desktop app (Tauri 2). Opens one repo and keeps the webview's board live.

use conclave_studio::board::{self, Board};
use conclave_studio::document::{self, DocumentView};
use conclave_studio::inbox::{self, InboxItem};
use conclave_studio::library;
use conclave_studio::onboarding::{self, InitOptions, RepoInfo, ToolCheck};
use conclave::verify::{self, Outcome};
use conclave_studio::bridge;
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
fn open_repo(app: AppHandle, repo: State<Repo>, runs: State<Runs>, path: String) -> Result<Board, String> {
    let root = PathBuf::from(&path);
    let switching = current(&repo)?.is_some_and(|open| open != root);
    if switching && runs_lock(&runs)?.values().any(|run| !run.is_finished()) {
        return Err("bots are still running in this repository: stop them before you switch".to_string());
    }
    let snapshot = board::snapshot(&root).map_err(|e| format!("{e:#}"))?;
    let dir = data_dir(&app)?;
    projects::remember(&dir, &root).map_err(|e| format!("cannot remember {path}: {e:#}"))?;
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
    team::save(&root(&repo)?, &def).map_err(text)
}

#[tauri::command]
fn worktrees(repo: State<Repo>) -> Result<Vec<Worktree>, String> {
    worktree::list(&root(&repo)?).map_err(text)
}

#[tauri::command]
fn worktree_remove(repo: State<Repo>, role: Role, task: String) -> Result<(), String> {
    worktree::remove(&root(&repo)?, role, &task).map_err(text)
}

/// Send every event to the webview. A coding run that ends well hands its task to QA.
fn emitter(app: AppHandle, root: PathBuf, task: Option<String>) -> impl FnMut(Envelope) + Send + 'static {
    move |env: Envelope| {
        let done_ok = matches!(env.event, BotEvent::TurnCompleted { ok: true, .. });
        let bot = env.bot.clone();
        let mut events = vec![env];
        if let (true, Some(task)) = (done_ok, &task)
            && let Err(e) = dispatch::finished(&root, task, now_ms())
        {
            events.push(Envelope::new(&bot, BotEvent::Warning { message: format!("{task} stays where it is: {e:#}") }));
        }
        for env in events {
            if let Err(e) = app.emit("bot-event", &env) {
                eprintln!("conclave-studio: cannot deliver a bot event, the window is gone: {e}");
            }
        }
    }
}

fn launch(app: AppHandle, runs: &State<Runs>, root: PathBuf, def: &BotDef, cwd: &Path, prompt: &str, task: Option<String>) -> Result<(), String> {
    let mut live = runs_lock(runs)?;
    live.retain(|_, run| !run.is_finished());
    if live.contains_key(&def.role) {
        return Err(format!("{} is already running; stop it first", team::key(def.role)));
    }
    // Claude asks for permissions through Studio's own executable, started as the bridge.
    let exe = std::env::current_exe().map_err(|e| format!("cannot find Studio's executable: {e}"))?;
    let socket = bridge::socket_path(&root, def.role).map_err(text)?;
    let target = runner::BridgeTarget { exe: &exe, socket };
    let run = runner::start(runner::spec_for(def, cwd, prompt, Some(target)), emitter(app, root, task));
    live.insert(def.role, run);
    Ok(())
}

/// The PO hands a ready task to a coding bot: worktree, handoffs, then the run (BR-4).
#[tauri::command]
fn assign_task(app: AppHandle, repo: State<Repo>, runs: State<Runs>, task: String, role: Role) -> Result<(), String> {
    let root = root(&repo)?;
    let def = team::load(&root, role).map_err(text)?;
    let prompt = dispatch::task_prompt(&root, &task).map_err(text)?;
    if runs_lock(&runs)?.get(&role).is_some_and(|r| !r.is_finished()) {
        return Err(format!("{} is already running; stop it first", team::key(role)));
    }
    let wt = dispatch::assign(&root, &task, role, now_ms()).map_err(text)?;
    launch(app, &runs, root, &def, Path::new(&wt.path), &prompt, Some(task))
}

/// Run a bot on the repo itself with the PO's words (the PM writing an idea, the Tech Lead
/// revising an ADR). Bots that write code only run through `assign_task` (R-0003-7).
#[tauri::command]
fn run_bot(app: AppHandle, repo: State<Repo>, runs: State<Runs>, role: Role, prompt: String) -> Result<(), String> {
    if role.implements_tasks() || role == Role::Po {
        return Err(format!("{} works on tasks: assign it one from the board", team::key(role)));
    }
    let root = root(&repo)?;
    let def = team::load(&root, role).map_err(text)?;
    launch(app, &runs, root.clone(), &def, &root, &prompt, None)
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

#[tauri::command]
fn approve(runs: State<Runs>, role: Role, request_id: String, approve: bool) -> Result<(), String> {
    let live = runs_lock(&runs)?;
    let run = live.get(&role).ok_or_else(|| format!("{} is not running", team::key(role)))?;
    run.approve(&request_id, approve).map_err(text)
}

/// `--repo <path>`, else the last repo opened, else none (the webview asks for one). Until the
/// first-launch screens are finished nothing is reopened: a fresh install starts empty.
fn initial_repo(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let args: Vec<String> = std::env::args().collect();
    let from_args = args.windows(2).find(|w| w[0] == "--repo").map(|w| PathBuf::from(&w[1]));
    let dir = data_dir(app)?;
    let last = if onboarding::is_done(&dir) { projects::paths(&dir).map_err(text)?.into_iter().next() } else { None };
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
            eprintln!("conclave-studio: stopped watching {}: {e}", root.display());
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
            eprintln!("conclave-studio permission bridge: {e:#}");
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
        eprintln!("conclave-studio: bots use the app's PATH: {e:#}");
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some(bridge::SUBCOMMAND) {
        permission_bridge(&args);
    }
    use_login_shell_path();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Repo::default())
        .manage(Runs::default())
        .setup(|app| {
            let handle = app.handle().clone();
            *app.state::<Repo>().0.lock().map_err(|e| e.to_string())? = initial_repo(&handle)?;
            std::thread::spawn(move || watch(handle));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            repo_path,
            open_repo,
            init_repo,
            onboarding_state,
            onboarding_tools,
            repo_inspect,
            onboarding_finish,
            repo_list,
            repo_forget,
            board_snapshot,
            inbox_items,
            document_view,
            document_diff,
            documents,
            search,
            answer_question,
            request_changes,
            run_check,
            accept,
            team_list,
            team_save,
            worktrees,
            worktree_remove,
            assign_task,
            run_bot,
            stop_bot,
            set_paused,
            setup_check,
            setup_fix,
            approve
        ])
        .run(tauri::generate_context!())
        .expect("error while running Conclave Studio");
}
