use super::commands::{commands, desktop_arg};
use super::*;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

mod app_update;

// Every shared command keeps its Tauri name, argument convention and scheduling mode.
macro_rules! tauri_commands {
    ($($mode:tt $name:ident [$($state:ident),*] ($($arg:ident : $ty:ty),*) -> $ret:ty;)*) => {
        $(
            #[tauri::command $mode]
            fn $name(state: tauri::State<'_, Desktop>, $($arg: $ty),*) -> $ret {
                let _desktop = state.inner();
                super::$name($(desktop_arg!(_desktop, $state),)* $($arg),*)
            }
        )*

        pub fn run() {
            initialize_process();
            tauri::Builder::default()
                .plugin(tauri_plugin_dialog::init())
                .plugin(tauri_plugin_updater::Builder::new().build())
                .plugin(tauri_plugin_notification::init())
                .manage(app_update::Pending::default())
                .setup(setup_desktop)
                .invoke_handler(tauri::generate_handler![
                    $($name,)*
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
    };
}
commands!(tauri_commands);

fn setup_desktop(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    app.manage(app_update::prepare_data(&handle));
    let events = handle.clone();
    let dialogs = handle.clone();
    let desktop = Desktop::new(
        app.path().app_data_dir()?,
        app.path().home_dir()?,
        repo_arg(),
        Box::new(move |event, value| events.emit(event, value).map_err(|e| e.to_string())),
        Box::new(move |title, message, button| {
            Ok(dialogs.dialog().message(message).title(title).kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(button.into(), "Cancel".into()))
                .blocking_show())
        }),
    )?;
    app.manage(desktop.clone());
    app_update::add_menu_item(&handle)?;
    app_update::watch(handle.clone());
    app_update::install_when_idle(handle);
    std::thread::spawn(move || watch(desktop));
    Ok(())
}

fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    let state = app.state::<Desktop>();
    let bots = running_bots(&state);
    match event {
        tauri::RunEvent::ExitRequested { code: None, api, .. } => {
            if bots.is_empty() {
                if app_update::install_on_quit(app) { api.prevent_exit(); }
                return;
            }
            api.prevent_exit();
        }
        tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::CloseRequested { api, .. }, .. }
            if !bots.is_empty() => api.prevent_close(),
        _ => return,
    }
    let handle = app.clone();
    app.dialog().message(quit_message(&bots)).title("Quit Conclave Studio?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Quit".into(), "Keep working".into()))
        .show(move |quit| {
            if quit { handle.exit(0); }
        });
}
