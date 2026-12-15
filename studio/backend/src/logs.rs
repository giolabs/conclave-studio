//! Studio's own log: one text file the PO can open or send when something goes wrong.
//!
//! `~/Library/Logs/Conclave Studio/studio.log` on macOS, next to the install log. It holds
//! errors and warnings from the app, from the webview and from bot runs. It never holds bot
//! prompts, document text or credentials. When it passes [`MAX_BYTES`] it becomes
//! `studio.log.1` and a new file starts, so it never grows past twice that.

use anyhow::{Context, Result};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_BYTES: u64 = 1024 * 1024;
/// A line longer than this is cut: one runaway message must not fill the file.
const MAX_LINE: usize = 4000;

/// The folder both logs live in.
pub fn dir(home: &Path) -> PathBuf {
    home.join("Library").join("Logs").join("Conclave Studio")
}

pub fn path(home: &Path) -> PathBuf {
    dir(home).join("studio.log")
}

/// 2026-12-11T18:33:39Z for seconds since 1970, without a date library.
pub fn timestamp(secs: u64) -> String {
    let days = secs / 86_400;
    let (h, m, s) = ((secs % 86_400) / 3600, (secs % 3600) / 60, secs % 60);
    // Civil date from a day count (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}Z")
}

fn rotate(log: &Path) -> Result<()> {
    let too_big = std::fs::metadata(log).is_ok_and(|meta| meta.len() >= MAX_BYTES);
    if too_big {
        let old = log.with_extension("log.1");
        std::fs::rename(log, &old).with_context(|| format!("cannot move {} to {}", log.display(), old.display()))?;
    }
    Ok(())
}

/// Add one line to `log`: time, level, where it comes from, and the message on one line.
pub fn append(log: &Path, secs: u64, level: &str, source: &str, message: &str) -> Result<()> {
    if let Some(parent) = log.parent() {
        std::fs::create_dir_all(parent).with_context(|| format!("cannot create {}", parent.display()))?;
    }
    rotate(log)?;
    let one_line: String = message.replace('\n', " ⏎ ").chars().take(MAX_LINE).collect();
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(log).with_context(|| format!("cannot open {}", log.display()))?;
    writeln!(file, "{} {level:<5} [{source}] {one_line}", timestamp(secs)).with_context(|| format!("cannot write {}", log.display()))
}

fn write(level: &str, source: &str, message: &str) {
    // The terminal that started the app sees every line too.
    eprintln!("conclave-studio: {level} [{source}] {message}");
    let Some(home) = std::env::var_os("HOME") else {
        eprintln!("conclave-studio: no HOME, so the line above is not in the log file");
        return;
    };
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    // A log that cannot be written must not take the app down: say so where it can be seen.
    if let Err(e) = append(&path(Path::new(&home)), secs, level, source, message) {
        eprintln!("conclave-studio: the line above is not in the log file: {e:#}");
    }
}

pub fn error(source: &str, message: &str) {
    write("ERROR", source, message);
}

pub fn warn(source: &str, message: &str) {
    write("WARN", source, message);
}

pub fn info(source: &str, message: &str) {
    write("INFO", source, message);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamps_are_utc_dates() {
        assert_eq!(timestamp(0), "1970-01-01T00:00:00Z");
        assert_eq!(timestamp(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(timestamp(1_797_014_019), "2026-12-11T18:33:39Z");
    }

    #[test]
    fn appends_one_line_per_message_and_rotates() {
        let home = std::env::temp_dir().join(format!("conclave-logs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let log = path(&home);
        append(&log, 0, "ERROR", "webview", "first\nsecond").unwrap();
        append(&log, 60, "WARN", "bot pm", "x").unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(text, "1970-01-01T00:00:00Z ERROR [webview] first ⏎ second\n1970-01-01T00:01:00Z WARN  [bot pm] x\n");

        std::fs::write(&log, vec![b'a'; MAX_BYTES as usize]).unwrap();
        append(&log, 0, "INFO", "app", "after").unwrap();
        assert_eq!(std::fs::metadata(log.with_extension("log.1")).unwrap().len(), MAX_BYTES);
        assert!(std::fs::read_to_string(&log).unwrap().ends_with("[app] after\n"));
        std::fs::remove_dir_all(&home).unwrap();
    }
}
