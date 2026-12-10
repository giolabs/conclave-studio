//! Conclave Studio desktop app (Tauri 2). Opens one repo and keeps the webview's board live.

use conclave_studio::board::{self, Board};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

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
        .invoke_handler(tauri::generate_handler![repo_path, open_repo, board_snapshot])
        .run(tauri::generate_context!())
        .expect("error while running Conclave Studio");
}
