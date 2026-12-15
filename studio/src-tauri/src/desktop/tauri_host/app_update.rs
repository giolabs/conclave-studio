//! In-app updates (ADR-0004): the one network request Studio makes.
//!
//! Studio reads `latest.json` from the repository's latest GitHub release at launch and once a
//! day, and tells the webview with `update-available`. Installing saves the work first: running
//! bots are stopped (their turns are already on disk and can be continued), the data folder is
//! backed up, and only a download whose signature matches the key built into the app is
//! installed. Anything that fails before the install leaves the running version untouched.

use super::{Desktop, data_dir, now_ms, running_bots, text};
use crate::logs;
use crate::upgrade::{self, Prepared};
use serde::Serialize;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// How often a running Studio looks for a new release.
const RECHECK: Duration = Duration::from_secs(24 * 3600);
/// How often "Update when they finish" looks at the bots.
const IDLE_POLL: Duration = Duration::from_secs(2);
/// How long stopped bots get to exit before the install goes on without waiting.
const STOP_WAIT: Duration = Duration::from_secs(10);

/// The release found by the last check, and whether to install it when the PO quits.
#[derive(Default)]
pub struct Pending {
    update: Mutex<Option<Update>>,
    on_quit: AtomicBool,
    /// Install as soon as no bot is running, so no turn is cut off.
    when_idle: AtomicBool,
    installing: AtomicBool,
}

/// What launching this version did to the data folder, or why it could not prepare it.
pub struct Launch(pub Result<Prepared, String>);

/// A newer release, as the webview shows it.
#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    /// Markdown from the release's `docs/releases/vX.Y.Z.md`.
    pub notes: String,
    /// Seconds since 1970, when the release says.
    pub date: Option<i64>,
}

/// Where the install stands, sent as `update-progress`.
#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    /// `bots`, `backup`, `download`, `install` or `restart`.
    pub step: &'static str,
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// The launch state for the webview: this version, the previous one and the backup taken.
#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub current: String,
    /// False in builds without the update key (local builds): no check is made.
    pub enabled: bool,
    pub launch: Option<Prepared>,
    pub launch_error: Option<String>,
}

/// Back up and migrate the data folder before anything reads it.
pub fn prepare_data(app: &AppHandle) -> Launch {
    let outcome = app.path().app_data_dir().map_err(|e| e.to_string()).and_then(|dir| upgrade::prepare(&dir, &app.package_info().version.to_string(), now_ms() / 1000).map_err(text));
    match &outcome {
        Ok(p) if p.backup.is_some() => logs::info("update", &format!("data folder backed up to {} and migrated: {:?}", p.backup.as_deref().unwrap_or_default(), p.migrated)),
        Ok(_) => {}
        Err(e) => logs::error("update", &format!("data folder left as it is: {e}")),
    }
    Launch(outcome)
}

/// Whether this build carries the key that update signatures are checked against.
fn enabled(app: &AppHandle) -> bool {
    let config = app.config().plugins.0.get("updater");
    config.and_then(|c| c.get("pubkey")).and_then(|k| k.as_str()).is_some_and(|k| !k.trim().is_empty())
}

/// Look for a newer release and remember it for [`update_install`].
async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    if !enabled(app) {
        return Ok(None);
    }
    let found = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| format!("cannot check for updates: {e}"))?;
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone().unwrap_or_default(),
        date: u.date.map(|d| d.unix_timestamp()),
    });
    *app.state::<Pending>().update.lock().map_err(|e| e.to_string())? = found;
    Ok(info)
}

/// The id of "Check for Updates…" in the app menu.
const CHECK_ITEM: &str = "check-updates";

/// Add "Check for Updates…" to the app menu, after "About". Choosing it asks the webview to
/// check (`check-updates`), which answers with a toast as the Help menu's item does.
pub fn add_menu_item(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    let item = MenuItem::with_id(app, CHECK_ITEM, "Check for Updates…", true, None::<&str>)?;
    let items = menu.items()?;
    if let Some(app_menu) = items.first().and_then(|i| i.as_submenu()) {
        app_menu.insert(&item, 1)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == CHECK_ITEM
            && let Err(e) = app.emit("check-updates", ())
        {
            logs::warn("update", &format!("could not ask the window to check for updates: {e}"));
        }
    });
    Ok(())
}

/// Check at launch and then once a day; tell the webview when there is a release.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || loop {
        match tauri::async_runtime::block_on(check(&app)) {
            Ok(Some(info)) => {
                if let Err(e) = app.emit("update-available", &info) {
                    logs::warn("update", &format!("stopped looking for updates: {e}"));
                    return;
                }
            }
            Ok(None) => {}
            Err(e) => logs::warn("update", &e),
        }
        std::thread::sleep(RECHECK);
    });
}

#[tauri::command]
pub fn update_status(app: AppHandle, launch: State<Launch>) -> Status {
    let (launch, launch_error) = match &launch.0 {
        Ok(p) => (Some(p.clone()), None),
        Err(e) => (None, Some(e.clone())),
    };
    Status { current: app.package_info().version.to_string(), enabled: enabled(&app), launch, launch_error }
}

/// After an update, read the open repository back with this build (board, team, models, bot
/// turns), so a format it cannot read shows before a bot starts. Empty with no repository open.
#[tauri::command]
pub fn update_self_check(desktop: State<'_, Desktop>) -> Result<Vec<upgrade::Check>, String> {
    let open = desktop.0.repo.0.lock().map_err(|e| e.to_string())?.clone();
    Ok(open.map(|root| upgrade::self_check(&root)).unwrap_or_default())
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    check(&app).await
}

/// Install now: stop the bots when `stop_bots`, back up, download, verify, install, restart.
#[tauri::command]
pub async fn update_install(app: AppHandle, stop_bots: bool) -> Result<(), String> {
    let bots = running_bots(&app.state::<Desktop>());
    if !bots.is_empty() && !stop_bots {
        return Err(format!("{} still working: stop them first", bots.join(", ")));
    }
    let pending = app.state::<Pending>();
    if pending.installing.swap(true, Ordering::SeqCst) {
        return Err("the update is already being installed".to_string());
    }
    let outcome = install(&app).await;
    pending.installing.store(false, Ordering::SeqCst);
    outcome?;
    progress(&app, "restart", 0, None);
    app.restart()
}

/// Install the pending release once every running bot has finished its turn.
#[tauri::command]
pub fn update_when_idle(pending: State<Pending>, enabled: bool) {
    pending.when_idle.store(enabled, Ordering::SeqCst);
}

/// Waits for the bots when the PO chose "Update when they finish", then installs and restarts.
pub fn install_when_idle(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(IDLE_POLL);
        let pending = app.state::<Pending>();
        if !pending.when_idle.load(Ordering::SeqCst) || !running_bots(&app.state::<Desktop>()).is_empty() {
            continue;
        }
        pending.when_idle.store(false, Ordering::SeqCst);
        if let Err(e) = tauri::async_runtime::block_on(update_install(app.clone(), false)) {
            logs::error("update", &format!("not installed after the bots finished, the current version stays: {e}"));
            if let Err(e) = app.emit("update-failed", &e) {
                logs::warn("update", &format!("cannot tell the webview the update failed: {e}"));
            }
        }
    });
}

/// Install the pending release when the PO quits instead of now.
#[tauri::command]
pub fn update_on_quit(pending: State<Pending>, enabled: bool) {
    pending.on_quit.store(enabled, Ordering::SeqCst);
}

/// Called when the PO quits with no bot running: install first when they asked for it.
/// Returns true when the exit has to wait for the install.
pub fn install_on_quit(app: &AppHandle) -> bool {
    let pending = app.state::<Pending>();
    let has_update = pending.update.lock().is_ok_and(|u| u.is_some());
    if !pending.on_quit.load(Ordering::SeqCst) || !has_update || pending.installing.swap(true, Ordering::SeqCst) {
        return false;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = install(&handle).await {
            logs::error("update", &format!("not installed on quit, the current version stays: {e}"));
        }
        handle.exit(0);
    });
    true
}

async fn install(app: &AppHandle) -> Result<(), String> {
    let update = app.state::<Pending>().update.lock().map_err(|e| e.to_string())?.clone().ok_or("no update to install: check again")?;
    progress(app, "bots", 0, None);
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || stop_all_bots(&handle)).await.map_err(|e| e.to_string())??;
    progress(app, "backup", 0, None);
    let dir = data_dir(&app.state::<Desktop>())?;
    let saved = upgrade::backup(&dir, &update.current_version, now_ms() / 1000).map_err(text)?;
    logs::info("update", &format!("installing {} over {}, data backed up to {}", update.version, update.current_version, saved.display()));
    let mut downloaded = 0u64;
    let bytes = update
        .download(|chunk, total| {
            downloaded += chunk as u64;
            progress(app, "download", downloaded, total);
        }, || {})
        .await
        .map_err(|e| format!("download failed, nothing was installed: {e}"))?;
    progress(app, "install", downloaded, Some(downloaded));
    update.install(bytes).map_err(|e| format!("install failed, the current version stays: {e}"))
}

/// Stop every running bot and wait for it to exit. Their turns are already saved under
/// `.conclave/studio/bots/`, so each can be continued after the restart.
fn stop_all_bots(app: &AppHandle) -> Result<(), String> {
    let desktop = app.state::<Desktop>();
    let runs = &desktop.inner().0.runs;
    {
        let live = runs.0.lock().map_err(|e| format!("run state is poisoned: {e}"))?;
        for run in live.values().filter(|r| !r.is_finished()) {
            run.stop().map_err(text)?;
        }
    }
    let started = Instant::now();
    while !running_bots(&desktop).is_empty() {
        if started.elapsed() > STOP_WAIT {
            logs::warn("update", "bots did not exit in time; installing anyway");
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Ok(())
}

fn progress(app: &AppHandle, step: &'static str, downloaded: u64, total: Option<u64>) {
    if let Err(e) = app.emit("update-progress", Progress { step, downloaded, total }) {
        logs::warn("update", &format!("cannot show the update's progress: {e}"));
    }
}
