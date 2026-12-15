//! Finishing a repository's setup: the files Studio would write, shown before it writes them.
//!
//! Every change is computed from the repository as it is now, listed with the full content
//! of each file before and after, and written only when the PO applies it. Nothing is
//! committed or pushed.

use crate::pipeline::Role;
use crate::team;
use anyhow::{Context, Result, bail};
use conclave::config::INDEX_FILE;
use serde::Serialize;
use serde_json::Value;
use std::path::Path;

/// The plugin's install id: its name and the marketplace that lists it.
pub const PLUGIN_ID: &str = "conclave@giolabs";
/// The id the plugin had before the repository became Conclave Studio. The marketplace's
/// `renames` map moves it to [`PLUGIN_ID`] when the marketplace updates.
pub const LEGACY_PLUGIN_ID: &str = "conclave-sdd@giolabs";
/// The marketplace's name, as `marketplace.json` declares it.
pub const MARKETPLACE_NAME: &str = "giolabs";
/// The repository that holds the marketplace.
pub const MARKETPLACE: &str = "giolabs/conclave-studio";
/// Studio's own state (R-0003-6).
pub const STUDIO_DIR: &str = ".conclave/studio/";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FileChange {
    /// Relative to the repository root.
    pub path: String,
    /// `None` for a new file.
    pub before: Option<String>,
    pub after: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub id: String,
    pub title: String,
    pub files: Vec<FileChange>,
}

/// The bots without a definition file in `.conclave/team/`.
pub fn missing_bots(root: &Path) -> Vec<Role> {
    team::BOTS.into_iter().filter(|role| !root.join(team::default_def(*role).path).is_file()).collect()
}

fn read_optional(path: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("cannot read {}", path.display())),
    }
}

fn ignored(lines: &str, entry: &str) -> bool {
    let bare = entry.trim_matches('/');
    lines.lines().map(|l| l.trim().trim_matches('/')).any(|l| l == bare || l == ".conclave")
}

/// The entries `.gitignore` still needs: Studio's state and the local index.
pub fn missing_ignores(root: &Path) -> Result<Vec<String>> {
    let current = read_optional(&root.join(".gitignore"))?.unwrap_or_default();
    Ok([STUDIO_DIR, INDEX_FILE].into_iter().filter(|entry| !ignored(&current, entry)).map(str::to_string).collect())
}

fn gitignore_change(root: &Path) -> Result<Option<Change>> {
    let missing = missing_ignores(root)?;
    if missing.is_empty() {
        return Ok(None);
    }
    let before = read_optional(&root.join(".gitignore"))?;
    let current = before.clone().unwrap_or_default();
    let sep = if current.is_empty() || current.ends_with('\n') { "" } else { "\n" };
    let after = format!("{current}{sep}# conclave: local state, never committed\n{}\n", missing.join("\n"));
    let title = if missing.len() == 1 { "Add 1 .gitignore entry".to_string() } else { format!("Add {} .gitignore entries", missing.len()) };
    Ok(Some(Change { id: "gitignore".into(), title, files: vec![FileChange { path: ".gitignore".into(), before, after }] }))
}

fn team_change(root: &Path) -> Option<Change> {
    let missing = missing_bots(root);
    if missing.is_empty() {
        return None;
    }
    let files: Vec<FileChange> = missing.iter().map(|role| team::default_def(*role)).map(|def| FileChange { path: def.path.clone(), before: None, after: team::render(&def) }).collect();
    let title = if files.len() == 1 { "Add 1 bot definition".to_string() } else { format!("Add {} bot definitions", files.len()) };
    Some(Change { id: "team".into(), title, files })
}

/// The file changes the repository still needs, in the order they are listed.
pub fn changes(root: &Path) -> Result<Vec<Change>> {
    Ok(team_change(root).into_iter().chain(gitignore_change(root)?).collect())
}

/// Write the changes named in `ids`, computed again from the repository as it is now.
/// Returns the paths written, relative to the root.
pub fn apply(root: &Path, ids: &[String]) -> Result<Vec<String>> {
    let pending = changes(root)?;
    if let Some(unknown) = ids.iter().find(|id| !pending.iter().any(|c| &c.id == *id)) {
        bail!("`{unknown}` is not a pending change in this repository");
    }
    let mut written = Vec::new();
    for file in pending.into_iter().filter(|c| ids.contains(&c.id)).flat_map(|c| c.files) {
        let path = root.join(&file.path);
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
        }
        std::fs::write(&path, &file.after).with_context(|| format!("cannot write {}", path.display()))?;
        written.push(file.path);
    }
    Ok(written)
}

/// Whether Claude Code has the conclave plugin on for a repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PluginState {
    Enabled,
    /// On under its old id, which the next marketplace update renames.
    Legacy,
    Off,
}

fn enabled_ids(settings: &Path) -> Result<(bool, bool)> {
    let Some(raw) = read_optional(settings)? else { return Ok((false, false)) };
    let json: Value = serde_json::from_str(&raw).with_context(|| format!("{} is not valid JSON", settings.display()))?;
    let on = |id: &str| json["enabledPlugins"][id].as_bool().unwrap_or(false);
    Ok((on(PLUGIN_ID), on(LEGACY_PLUGIN_ID)))
}

/// The plugin's state for this repository: from the project's settings, the PO's local
/// ones, or their user settings under `home`. The current id wins over the old one.
pub fn plugin_state(root: &Path, home: Option<&Path>) -> Result<PluginState> {
    let project = [root.join(".claude/settings.json"), root.join(".claude/settings.local.json")];
    let user = home.map(|home| home.join(".claude/settings.json"));
    let mut legacy = false;
    for file in project.iter().chain(user.iter()) {
        let (current, old) = enabled_ids(file)?;
        if current {
            return Ok(PluginState::Enabled);
        }
        legacy |= old;
    }
    Ok(if legacy { PluginState::Legacy } else { PluginState::Off })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-repair-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lists_the_missing_bots_and_ignores_then_writes_only_what_was_picked() {
        let root = repo("apply");
        std::fs::write(root.join(".gitignore"), "/target").unwrap();
        team::save(&root, &team::default_def(Role::Pm)).unwrap();
        let pending = changes(&root).unwrap();
        assert_eq!(pending.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), ["Add 5 bot definitions", "Add 2 .gitignore entries"]);
        assert!(pending[0].files.iter().all(|f| f.before.is_none() && f.after.starts_with("---\nrole: ")));
        assert_eq!(pending[1].files[0].before.as_deref(), Some("/target"));
        assert!(pending[1].files[0].after.starts_with("/target\n# conclave"));

        assert_eq!(apply(&root, &["gitignore".to_string()]).unwrap(), [".gitignore"]);
        assert!(missing_ignores(&root).unwrap().is_empty());
        assert_eq!(missing_bots(&root).len(), 5);
        assert!(apply(&root, &["gitignore".to_string()]).is_err(), "nothing left to change there");
        apply(&root, &["team".to_string()]).unwrap();
        assert!(changes(&root).unwrap().is_empty());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_repo_that_ignores_all_of_conclave_needs_no_entry() {
        let root = repo("ignored");
        std::fs::write(root.join(".gitignore"), ".conclave/\n").unwrap();
        assert!(missing_ignores(&root).unwrap().is_empty());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn the_plugin_counts_as_enabled_from_project_or_user_settings() {
        let root = repo("plugin");
        let home = repo("plugin-home");
        assert_eq!(plugin_state(&root, Some(&home)).unwrap(), PluginState::Off);
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude/settings.json"), r#"{"enabledPlugins":{"conclave@giolabs":true}}"#).unwrap();
        assert_eq!(plugin_state(&root, Some(&home)).unwrap(), PluginState::Enabled);
        assert_eq!(plugin_state(&root, None).unwrap(), PluginState::Off);
        std::fs::create_dir_all(root.join(".claude")).unwrap();
        std::fs::write(root.join(".claude/settings.json"), r#"{"enabledPlugins":{"conclave@giolabs":false}}"#).unwrap();
        assert_eq!(plugin_state(&root, None).unwrap(), PluginState::Off);
        std::fs::write(root.join(".claude/settings.json"), "{ not json").unwrap();
        assert!(plugin_state(&root, None).is_err());
        for dir in [root, home] {
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn the_old_plugin_id_is_legacy_unless_the_new_one_is_on() {
        let root = repo("legacy");
        let home = repo("legacy-home");
        std::fs::create_dir_all(root.join(".claude")).unwrap();
        std::fs::write(root.join(".claude/settings.json"), r#"{"enabledPlugins":{"conclave-sdd@giolabs":true}}"#).unwrap();
        assert_eq!(plugin_state(&root, Some(&home)).unwrap(), PluginState::Legacy);
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(home.join(".claude/settings.json"), r#"{"enabledPlugins":{"conclave@giolabs":true}}"#).unwrap();
        assert_eq!(plugin_state(&root, Some(&home)).unwrap(), PluginState::Enabled);
        for dir in [root, home] {
            std::fs::remove_dir_all(dir).unwrap();
        }
    }
}
