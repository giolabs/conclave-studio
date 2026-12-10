//! Conclave Studio desktop app (Tauri 2). Opens one repo and keeps the webview's board live.

use conclave_studio::board::{self, Board};
use conclave_studio::document::{self, DocumentView};
use conclave_studio::inbox::{self, InboxItem};
use conclave::verify::{self, Outcome};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// How often the board is recomputed. SPEC-0004 asks for updates within about a second.
const POLL: Duration = Duration::from_millis(800);
const LAST_REPO_FILE: &str = "last-repo.txt";

#[derive(Default)]
struct Repo(Mutex<Option<PathBuf>>);

fn current(repo: &State<Repo>) -> Result<Option<PathBuf>, String> {
    repo.0.lock().map(|r| r.clone()).map_err(|e| format!("repo state is poisoned: {e}"))
}

#[tauri::command]
fn repo_path(repo: State<Repo>) -> Result<Option<String>, String> {
    Ok(current(&repo)?.map(|p| p.display().to_string()))
}

#[tauri::command]
fn open_repo(app: AppHandle, repo: State<Repo>, path: String) -> Result<Board, String> {
    let root = PathBuf::from(&path);
    let snapshot = board::snapshot(&root).map_err(|e| format!("{e:#}"))?;
    remember(&app, &root).map_err(|e| format!("cannot remember {path}: {e:#}"))?;
    *repo.0.lock().map_err(|e| format!("repo state is poisoned: {e}"))? = Some(root);
    Ok(snapshot)
}

#[tauri::command]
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

#[tauri::command]
fn inbox_items(repo: State<Repo>) -> Result<Vec<InboxItem>, String> {
    inbox::inbox(&root(&repo)?).map_err(text)
}

#[tauri::command]
fn document_view(repo: State<Repo>, id: String) -> Result<DocumentView, String> {
    document::view(&root(&repo)?, &id).map_err(text)
}

#[tauri::command]
fn document_diff(repo: State<Repo>, path: String, commit: String) -> Result<String, String> {
    document::diff(&root(&repo)?, &path, &commit).map_err(text)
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

fn remember(app: &AppHandle, root: &Path) -> anyhow::Result<()> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join(LAST_REPO_FILE), root.display().to_string())?;
    Ok(())
}

/// `--repo <path>`, else the last repo opened, else none (the webview asks for one).
fn initial_repo(app: &AppHandle) -> Option<PathBuf> {
    let args: Vec<String> = std::env::args().collect();
    let from_args = args.windows(2).find(|w| w[0] == "--repo").map(|w| PathBuf::from(&w[1]));
    let last = app.path().app_data_dir().ok().and_then(|d| std::fs::read_to_string(d.join(LAST_REPO_FILE)).ok());
    from_args.or_else(|| last.map(|s| PathBuf::from(s.trim()))).filter(|p| p.is_dir())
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Repo::default())
        .setup(|app| {
            let handle = app.handle().clone();
            *app.state::<Repo>().0.lock().map_err(|e| e.to_string())? = initial_repo(&handle);
            std::thread::spawn(move || watch(handle));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            repo_path,
            open_repo,
            board_snapshot,
            inbox_items,
            document_view,
            document_diff,
            answer_question,
            request_changes,
            run_check,
            accept
        ])
        .run(tauri::generate_context!())
        .expect("error while running Conclave Studio");
}
