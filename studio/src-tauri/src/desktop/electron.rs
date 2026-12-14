//! JSON Lines transport for the Electron process. The renderer never sees this pipe.

use super::commands::{commands, desktop_arg};
use super::*;
use serde::Deserialize;
use serde_json::json;
use std::io::{self, BufRead, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender};

type Reply = Result<Value, String>;

macro_rules! electron_commands {
    ($($mode:tt $name:ident [$($state:ident),*] ($($arg:ident : $ty:ty),*) -> $ret:ty;)*) => {
        fn dispatch(desktop: &Desktop, method: &str, args: Value) -> Reply {
            match method {
                $(
                    stringify!($name) => {
                        #[derive(Deserialize)]
                        #[serde(rename_all = "camelCase")]
                        struct Args { $($arg: $ty),* }
                        let Args { $($arg),* } = serde_json::from_value(args)
                            .map_err(|e| format!("invalid arguments for {method}: {e}"))?;
                        result(super::$name($(desktop_arg!(desktop, $state),)* $($arg),*))
                    }
                )*
                "update_self_check" => result(current(&desktop.0.repo).map(|open| {
                    open.map(|root| crate::upgrade::self_check(&root)).unwrap_or_default()
                })),
                "update_check" => Ok(Value::Null),
                "update_install" | "update_on_quit" | "update_when_idle" => {
                    Err("No signed Electron update channel is configured in this build.".into())
                }
                "host_quit_message" => {
                    let bots = running_bots(desktop);
                    result(Ok((!bots.is_empty()).then(|| quit_message(&bots))))
                }
                _ => Err(format!("unknown desktop command: {method}")),
            }
        }
    };
}
commands!(electron_commands);

fn result(value: Result<impl serde::Serialize, String>) -> Reply {
    serde_json::to_value(value?).map_err(|e| e.to_string())
}

fn send(value: Value) -> Result<(), String> {
    let mut output = io::stdout().lock();
    serde_json::to_writer(&mut output, &value).map_err(|e| e.to_string())?;
    writeln!(output).and_then(|()| output.flush()).map_err(|e| e.to_string())
}

#[derive(Default)]
struct Dialogs {
    sequence: AtomicU64,
    replies: Mutex<HashMap<u64, SyncSender<bool>>>,
}

impl Dialogs {
    fn confirm(&self, title: &str, message: &str, button: &str) -> Result<bool, String> {
        let id = self.sequence.fetch_add(1, Ordering::Relaxed);
        let (sender, reply) = mpsc::sync_channel(1);
        self.replies.lock().map_err(|e| e.to_string())?.insert(id, sender);
        let sent = send(json!({ "type": "confirm", "id": id, "title": title, "message": message, "button": button }));
        if let Err(error) = sent {
            self.replies.lock().map_err(|e| e.to_string())?.remove(&id);
            return Err(error);
        }
        reply.recv().map_err(|_| "the desktop closed before confirming".into())
    }

    fn answer(&self, id: u64, accepted: bool) -> anyhow::Result<()> {
        if let Some(reply) = self.replies.lock().map_err(|e| anyhow::anyhow!("{e}"))?.remove(&id) {
            reply.send(accepted)?;
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Message {
    Request { id: u64, method: String, args: Value },
    Confirm { id: u64, accepted: bool },
}

fn respond(id: u64, outcome: Reply) {
    let value = match outcome {
        Ok(value) => json!({ "type": "response", "id": id, "value": value }),
        Err(error) => json!({ "type": "response", "id": id, "error": error }),
    };
    if let Err(error) = send(value) {
        logs::warn("electron", &error);
    }
}

fn handle(line: &str, desktop: &Desktop, dialogs: &Dialogs, status: &Value) -> anyhow::Result<()> {
    match serde_json::from_str(line)? {
        Message::Confirm { id, accepted } => dialogs.answer(id, accepted),
        Message::Request { id, method, args } => {
            if method == "update_status" {
                respond(id, Ok(status.clone()));
                return Ok(());
            }
            let desktop = desktop.clone();
            let worker = std::thread::Builder::new().spawn(move || respond(id, dispatch(&desktop, &method, args)));
            if let Err(error) = worker {
                respond(id, Err(error.to_string()));
            }
            Ok(())
        }
    }
}

pub fn run() -> anyhow::Result<()> {
    let dir = PathBuf::from(std::env::var_os("CONCLAVE_ELECTRON_DATA_DIR")
        .ok_or_else(|| anyhow::anyhow!("missing Electron application data directory"))?);
    let home = PathBuf::from(std::env::var_os("HOME").ok_or_else(|| anyhow::anyhow!("no home folder"))?);
    let version = env!("CARGO_PKG_VERSION");
    let (launch, error) = match crate::upgrade::prepare(&dir, version, now_ms() / 1000) {
        Ok(prepared) => (Some(prepared), None),
        Err(e) => (None, Some(text(e))),
    };
    let status = json!({ "current": version, "enabled": false, "launch": launch, "launch_error": error });
    let dialogs = Arc::new(Dialogs::default());
    let confirm = Arc::clone(&dialogs);
    let desktop = Desktop::new(dir, home, repo_arg(),
        Box::new(|event, value| send(json!({ "type": "event", "event": event, "payload": value }))),
        Box::new(move |title, message, button| confirm.confirm(title, message, button)),
    ).map_err(anyhow::Error::msg)?;
    let watcher = desktop.clone();
    std::thread::spawn(move || watch(watcher));
    for line in io::stdin().lock().lines() {
        if let Err(error) = line.map_err(anyhow::Error::from).and_then(|line| handle(&line, &desktop, &dialogs, &status)) {
            logs::warn("electron", &format!("cannot read host message: {error:#}"));
        }
    }
    dialogs.replies.lock().map_err(|e| anyhow::anyhow!("{e}"))?.clear();
    desktop.shutdown().map_err(anyhow::Error::msg)
}
