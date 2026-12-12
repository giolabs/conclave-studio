//! The repositories the PO opened in Studio, most recent first.
//!
//! Studio works on one repository at a time (SPEC-0004). This list only remembers the others
//! so the PO can switch between them. It lives in the app's data folder, outside every repo.

use anyhow::{Context, Result};
use serde::Serialize;
use std::path::{Path, PathBuf};

pub const FILE: &str = "repos.txt";
/// Older entries fall off the list.
pub const MAX: usize = 12;

/// One remembered repository, as the sidebar shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Project {
    pub path: String,
    pub name: String,
    /// False when the folder is gone (moved, deleted, a drive not mounted).
    pub exists: bool,
}

/// The remembered paths, most recent first. No file yet means an empty list.
pub fn paths(dir: &Path) -> Result<Vec<PathBuf>> {
    let file = dir.join(FILE);
    let raw = match std::fs::read_to_string(&file) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e).with_context(|| format!("cannot read {}", file.display())),
    };
    Ok(raw.lines().map(str::trim).filter(|l| !l.is_empty()).map(PathBuf::from).collect())
}

/// Put `root` first in the list, without duplicates.
pub fn remember(dir: &Path, root: &Path) -> Result<()> {
    let mut all = vec![root.to_path_buf()];
    all.extend(paths(dir)?.into_iter().filter(|p| p != root));
    all.truncate(MAX);
    save(dir, &all)
}

/// Drop `root` from the list. The repository itself is not touched.
pub fn forget(dir: &Path, root: &Path) -> Result<()> {
    let rest: Vec<PathBuf> = paths(dir)?.into_iter().filter(|p| p != root).collect();
    save(dir, &rest)
}

/// Marks that the PO closed the open repository, so the next launch starts on the picker
/// instead of reopening it. Opening any repository clears the mark.
pub const CLOSED: &str = "closed";

pub fn set_closed(dir: &Path, closed: bool) -> Result<()> {
    let file = dir.join(CLOSED);
    if closed {
        std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
        return std::fs::write(&file, "").with_context(|| format!("cannot write {}", file.display()));
    }
    match std::fs::remove_file(&file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e).with_context(|| format!("cannot remove {}", file.display())),
        _ => Ok(()),
    }
}

pub fn is_closed(dir: &Path) -> bool {
    dir.join(CLOSED).exists()
}

pub fn list(dir: &Path) -> Result<Vec<Project>> {
    Ok(paths(dir)?.iter().map(|p| project(p)).collect())
}

fn project(path: &Path) -> Project {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string());
    Project { path: path.display().to_string(), name, exists: path.is_dir() }
}

fn save(dir: &Path, all: &[PathBuf]) -> Result<()> {
    std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
    let text: String = all.iter().map(|p| format!("{}\n", p.display())).collect();
    let file = dir.join(FILE);
    std::fs::write(&file, text).with_context(|| format!("cannot write {}", file.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-projects-{name}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).unwrap();
        }
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn remembers_most_recent_first_without_duplicates() {
        let dir = scratch("recent");
        let (a, b) = (dir.join("a"), dir.join("b"));
        std::fs::create_dir_all(&a).unwrap();
        assert_eq!(paths(&dir).unwrap(), Vec::<PathBuf>::new());
        remember(&dir, &a).unwrap();
        remember(&dir, &b).unwrap();
        remember(&dir, &a).unwrap();
        assert_eq!(paths(&dir).unwrap(), vec![a.clone(), b.clone()]);
        let listed = list(&dir).unwrap();
        assert_eq!((listed[0].name.as_str(), listed[0].exists), ("a", true));
        assert_eq!((listed[1].name.as_str(), listed[1].exists), ("b", false));
    }

    #[test]
    fn remembers_a_closed_repository_until_one_opens() {
        let dir = scratch("closed");
        assert!(!is_closed(&dir));
        set_closed(&dir, true).unwrap();
        assert!(is_closed(&dir));
        set_closed(&dir, false).unwrap();
        set_closed(&dir, false).unwrap();
        assert!(!is_closed(&dir));
    }

    #[test]
    fn forgets_one_and_caps_the_list() {
        let dir = scratch("cap");
        for i in 0..MAX + 3 {
            remember(&dir, &dir.join(format!("r{i}"))).unwrap();
        }
        let all = paths(&dir).unwrap();
        assert_eq!(all.len(), MAX);
        assert_eq!(all[0], dir.join(format!("r{}", MAX + 2)));
        forget(&dir, &all[0]).unwrap();
        assert_eq!(paths(&dir).unwrap().len(), MAX - 1);
        assert!(!paths(&dir).unwrap().contains(&all[0]));
    }
}
