//! Moving Studio's own data from one version to the next without losing any of it (ADR-0004).
//!
//! The app's data folder (outside every repo) holds the list of remembered repositories, the
//! onboarding flag and the closed mark. Its layout is numbered in `data-version`. On launch,
//! [`prepare`] backs the folder up before it changes anything, then runs the numbered
//! migrations that this build knows and the folder has not seen yet. Each migration runs once.

use crate::onboarding;
use crate::projects;
use anyhow::{Context, Result, bail};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// The layout number of the data folder, one per migration.
pub const VERSION_FILE: &str = "data-version";
/// The Studio version that last ran on this data folder.
pub const LAST_RUN_FILE: &str = "last-version";
/// Backups of the data folder, newest last by name. Never backed up itself.
pub const BACKUPS: &str = "backups";
/// Backups kept; older ones are removed.
pub const KEEP: usize = 3;

/// A step from layout `n - 1` to layout `n`, where `n` is its position in the list plus one.
type Migration = (&'static str, fn(&Path) -> Result<()>);

const MIGRATIONS: &[Migration] = &[("keep returning users past the onboarding", keep_returning_users)];

/// The layout this build writes.
pub fn current() -> u32 {
    MIGRATIONS.len() as u32
}

/// What launching this build did to the data folder.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Prepared {
    /// The Studio version that ran before this one, when it was a different version.
    pub updated_from: Option<String>,
    /// The backup taken before migrating, if any.
    pub backup: Option<String>,
    /// The migrations that ran, by description.
    pub migrated: Vec<String>,
}

/// Run on every launch, before anything reads the data folder.
pub fn prepare(dir: &Path, app_version: &str, now_secs: u64) -> Result<Prepared> {
    let last = read_trimmed(&dir.join(LAST_RUN_FILE))?;
    let layout = layout(dir)?;
    if layout > current() {
        bail!("Studio's data folder has layout {layout}, newer than this build understands ({}). Install the newer Studio again; your data was not changed", current());
    }
    let mut prepared = Prepared { updated_from: last.filter(|v| v != app_version), ..Prepared::default() };
    if has_data(dir)? && layout < current() {
        let from = prepared.updated_from.clone().unwrap_or_else(|| format!("layout-{layout}"));
        prepared.backup = Some(backup(dir, &from, now_secs)?.display().to_string());
        prepared.migrated = migrate(dir, layout)?;
    }
    std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
    write(&dir.join(VERSION_FILE), &current().to_string())?;
    write(&dir.join(LAST_RUN_FILE), app_version)?;
    Ok(prepared)
}

/// The layout number on disk. No file means the layout before numbering started: 0.
pub fn layout(dir: &Path) -> Result<u32> {
    match read_trimmed(&dir.join(VERSION_FILE))? {
        None => Ok(0),
        Some(raw) => raw.parse().with_context(|| format!("{} holds {raw:?}, not a number", dir.join(VERSION_FILE).display())),
    }
}

/// Run the migrations after `from`, in order. Stops at the first one that fails, so the
/// layout number on disk never claims a step that did not finish.
fn migrate(dir: &Path, from: u32) -> Result<Vec<String>> {
    let mut done = Vec::new();
    for (index, (what, step)) in MIGRATIONS.iter().enumerate().skip(from as usize) {
        step(dir).with_context(|| format!("data migration {} ({what}) failed", index + 1))?;
        write(&dir.join(VERSION_FILE), &(index + 1).to_string())?;
        done.push((*what).to_string());
    }
    Ok(done)
}

/// Migration 1. Builds before 0.1.2 had no onboarding. Someone who used one of them already
/// has remembered repositories, and finishing the onboarding without ticking "import" would
/// drop them from the list. Their data marks the onboarding as done instead.
fn keep_returning_users(dir: &Path) -> Result<()> {
    if onboarding::is_done(dir) || projects::paths(dir)?.is_empty() {
        return Ok(());
    }
    write(&dir.join(onboarding::DONE_FILE), "1")
}

/// Copy the data folder, without its backups, to `backups/<time>-from-<label>`, then keep
/// only the newest [`KEEP`]. Returns the new backup's folder.
pub fn backup(dir: &Path, label: &str, now_secs: u64) -> Result<PathBuf> {
    let stamp = crate::logs::timestamp(now_secs).replace([':', '-'], "");
    let target = dir.join(BACKUPS).join(format!("{stamp}-from-{}", safe(label)));
    copy_tree(dir, &target, Some(&dir.join(BACKUPS)))?;
    prune(dir)?;
    Ok(target)
}

/// The backups on disk, oldest first.
pub fn backups(dir: &Path) -> Result<Vec<PathBuf>> {
    let root = dir.join(BACKUPS);
    let entries = match std::fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e).with_context(|| format!("cannot read {}", root.display())),
    };
    let mut all = Vec::new();
    for entry in entries {
        let entry = entry.with_context(|| format!("cannot read {}", root.display()))?;
        if entry.file_type().with_context(|| format!("cannot read {}", entry.path().display()))?.is_dir() {
            all.push(entry.path());
        }
    }
    all.sort();
    Ok(all)
}

fn prune(dir: &Path) -> Result<()> {
    let all = backups(dir)?;
    for old in all.iter().take(all.len().saturating_sub(KEEP)) {
        std::fs::remove_dir_all(old).with_context(|| format!("cannot remove the old backup {}", old.display()))?;
    }
    Ok(())
}

fn copy_tree(from: &Path, to: &Path, skip: Option<&Path>) -> Result<()> {
    std::fs::create_dir_all(to).with_context(|| format!("cannot create {}", to.display()))?;
    for entry in std::fs::read_dir(from).with_context(|| format!("cannot read {}", from.display()))? {
        let entry = entry.with_context(|| format!("cannot read {}", from.display()))?;
        let path = entry.path();
        if Some(path.as_path()) == skip {
            continue;
        }
        let kind = entry.file_type().with_context(|| format!("cannot read {}", path.display()))?;
        let dest = to.join(entry.file_name());
        if kind.is_dir() {
            copy_tree(&path, &dest, None)?;
        } else if kind.is_file() {
            std::fs::copy(&path, &dest).with_context(|| format!("cannot copy {} to {}", path.display(), dest.display()))?;
        }
    }
    Ok(())
}

/// Whether the folder holds anything a migration could change.
fn has_data(dir: &Path) -> Result<bool> {
    match std::fs::read_dir(dir) {
        Ok(mut entries) => Ok(entries.any(|e| e.is_ok_and(|e| e.file_name() != BACKUPS))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e).with_context(|| format!("cannot read {}", dir.display())),
    }
}

fn read_trimmed(file: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(file) {
        Ok(raw) => Ok(Some(raw.trim().to_string()).filter(|s| !s.is_empty())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("cannot read {}", file.display())),
    }
}

fn write(file: &Path, text: &str) -> Result<()> {
    std::fs::write(file, format!("{text}\n")).with_context(|| format!("cannot write {}", file.display()))
}

/// One thing the first launch after an update reads back from the open repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Check {
    pub name: &'static str,
    pub ok: bool,
    /// What was read, or the error that stops the bots' flow.
    pub detail: String,
}

/// Read back what the bots' flow needs from `repo` with this build: the board, the team's
/// definitions and models, and the kept bot turns. Run after an update, so a format the new
/// version cannot read shows up before a bot is started.
pub fn self_check(repo: &Path) -> Vec<Check> {
    let studio = crate::pipeline::log::studio_dir(repo);
    vec![
        check("Board", crate::board::snapshot(repo).map(|b| format!("{} cards", b.cards.len()))),
        check("Team", crate::team::load_all(repo).map(|defs| format!("{} bots", defs.len()))),
        check("Team models", crate::models::load(repo).map(|m| format!("{:?} template", m.template))),
        check("Bot sessions", studio.and_then(|dir| crate::replay::Replay::load(&crate::replay::dir(&dir))).map(|r| format!("{} kept events", r.events().len()))),
    ]
}

fn check(name: &'static str, outcome: Result<String>) -> Check {
    match outcome {
        Ok(detail) => Check { name, ok: true, detail },
        Err(e) => Check { name, ok: false, detail: format!("{e:#}") },
    }
}

/// A version or label as a folder name: letters, digits, dots and dashes only.
fn safe(label: &str) -> String {
    label.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-upgrade-{name}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).unwrap();
        }
        dir
    }

    /// The data folder as Studio 0.1.4 left it: no layout number, two repositories, done.
    fn data_from_0_1_4(dir: &Path) {
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(dir.join(projects::FILE), "/Users/po/shop\n/Users/po/blog\n").unwrap();
        std::fs::write(dir.join(onboarding::DONE_FILE), "1\n").unwrap();
    }

    #[test]
    fn a_fresh_install_gets_the_current_layout_and_no_backup() {
        let dir = temp("fresh");
        let prepared = prepare(&dir, "0.1.5", 0).unwrap();
        assert_eq!(prepared, Prepared::default());
        assert_eq!(layout(&dir).unwrap(), current());
        assert!(backups(&dir).unwrap().is_empty());
    }

    #[test]
    fn updating_from_0_1_4_keeps_every_repository_and_backs_up_first() {
        let dir = temp("from-014");
        data_from_0_1_4(&dir);
        std::fs::write(dir.join(LAST_RUN_FILE), "0.1.4\n").unwrap();
        let prepared = prepare(&dir, "0.1.5", 1_797_100_000).unwrap();
        assert_eq!(prepared.updated_from.as_deref(), Some("0.1.4"));
        assert_eq!(projects::paths(&dir).unwrap(), vec![PathBuf::from("/Users/po/shop"), PathBuf::from("/Users/po/blog")]);
        assert!(onboarding::is_done(&dir));
        let saved = backups(&dir).unwrap();
        assert_eq!(saved.len(), 1);
        assert!(saved[0].ends_with("20261212T182640Z-from-0.1.4"), "{}", saved[0].display());
        assert!(saved[0].join(projects::FILE).is_file());
    }

    #[test]
    fn a_user_from_before_the_onboarding_does_not_see_it_again() {
        let dir = temp("pre-onboarding");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(projects::FILE), "/Users/po/shop\n").unwrap();
        let prepared = prepare(&dir, "0.1.5", 0).unwrap();
        assert_eq!(prepared.migrated, vec!["keep returning users past the onboarding".to_string()]);
        assert!(onboarding::is_done(&dir));
        assert_eq!(projects::paths(&dir).unwrap().len(), 1);
    }

    #[test]
    fn a_second_launch_changes_nothing() {
        let dir = temp("second");
        data_from_0_1_4(&dir);
        prepare(&dir, "0.1.5", 0).unwrap();
        let again = prepare(&dir, "0.1.5", 10).unwrap();
        assert_eq!(again, Prepared::default());
        assert_eq!(backups(&dir).unwrap().len(), 1);
    }

    #[test]
    fn a_newer_layout_is_left_untouched() {
        let dir = temp("newer");
        data_from_0_1_4(&dir);
        std::fs::write(dir.join(VERSION_FILE), "99\n").unwrap();
        let err = prepare(&dir, "0.1.5", 0).unwrap_err().to_string();
        assert!(err.contains("newer than this build"), "{err}");
        assert!(!dir.join(LAST_RUN_FILE).exists());
    }

    #[test]
    fn the_self_check_names_what_cannot_be_read() {
        let repo = temp("self-check");
        crate::onboarding::init(&repo, crate::onboarding::InitOptions::default()).unwrap();
        assert!(self_check(&repo).iter().all(|c| c.ok), "{:?}", self_check(&repo));
        std::fs::write(crate::team::team_dir(&repo).join("models.toml"), "template = 7\n").unwrap();
        let failed: Vec<&str> = self_check(&repo).iter().filter(|c| !c.ok).map(|c| c.name).collect();
        assert_eq!(failed, ["Team models"]);
    }

    #[test]
    fn only_the_newest_backups_are_kept() {
        let dir = temp("prune");
        data_from_0_1_4(&dir);
        for second in 0..5 {
            backup(&dir, "0.1.4", second).unwrap();
        }
        let kept = backups(&dir).unwrap();
        assert_eq!(kept.len(), KEEP);
        assert!(kept[0].to_string_lossy().contains("000002Z"));
        assert!(!kept.iter().any(|b| b.join(BACKUPS).exists()), "a backup never holds other backups");
    }
}
