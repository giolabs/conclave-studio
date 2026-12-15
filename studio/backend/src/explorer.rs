//! Read-only views of the current Git checkout for the Team Board file drawer.

use anyhow::{Context, Result, bail};
use conclave::index::Index;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::Read;
use std::path::{Component, Path};
use std::process::Command;

const PREVIEW_BYTES: usize = 96 * 1024;
const PREVIEW_LINES: usize = 400;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Status {
    Modified,
    Added,
    Untracked,
    Conflicted,
}

#[derive(Serialize)]
pub struct Entry {
    path: String,
    status: Option<Status>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Preview {
    Missing,
    Unsupported,
    Binary {
        bytes: u64,
    },
    Text {
        source: String,
        truncated: bool,
        document: Option<Document>,
    },
}

#[derive(Serialize)]
pub struct Document {
    id: String,
    kind: conclave::doc::Kind,
}

fn git(root: &Path, args: &[&str]) -> Result<Vec<u8>> {
    let out = Command::new("git")
        .current_dir(root)
        .args(["--literal-pathspecs", "-c", "core.fsmonitor=false"])
        .args(args)
        .output()
        .context("Could not run Git.")?;
    if !out.status.success() {
        bail!("Could not read the Git checkout.");
    }
    Ok(out.stdout)
}

fn paths(bytes: &[u8]) -> impl Iterator<Item = &str> {
    bytes
        .split(|&byte| byte == 0)
        .filter_map(|path| std::str::from_utf8(path).ok())
        .filter(|path| !path.is_empty())
}

fn relative(path: &str) -> Result<&Path> {
    let parsed = Path::new(path);
    if path.is_empty()
        || !parsed
            .components()
            .all(|part| matches!(part, Component::Normal(name) if name != ".git"))
    {
        bail!("Choose a file inside the open repository.");
    }
    Ok(parsed)
}

fn file_list(root: &Path, path: &str) -> Result<Vec<u8>> {
    git(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
            path,
        ],
    )
}

fn changes(bytes: &[u8]) -> BTreeMap<&str, Status> {
    paths(bytes)
        .filter_map(|row| {
            let code = row.as_bytes().get(..2)?;
            let path = row.get(3..)?;
            if row.as_bytes().get(2) != Some(&b' ') {
                return None;
            }
            let status = match code {
                b"??" => Status::Untracked,
                b"DD" | b"AU" | b"UD" | b"UA" | b"DU" | b"AA" | b"UU" => Status::Conflicted,
                code if code.contains(&b'A') => Status::Added,
                _ => Status::Modified,
            };
            Some((path, status))
        })
        .collect()
}

pub fn list(root: &Path) -> Result<Vec<Entry>> {
    let files = file_list(root, ".")?;
    let status = git(
        root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--no-renames",
        ],
    )
    .unwrap_or_default();
    let changes = changes(&status);
    let unique: std::collections::BTreeSet<_> = paths(&files).collect();
    Ok(unique
        .into_iter()
        .filter_map(|path| {
            let relative = relative(path).ok()?;
            let metadata = root.join(relative).symlink_metadata().ok()?;
            if metadata.is_dir() {
                return None;
            }
            Some(Entry {
                path: path.into(),
                status: changes.get(path).copied(),
            })
        })
        .collect())
}

/// Walk directory descriptors without following symlinks, even if a file changes between
/// Git authorization and open. Nonblocking open also keeps a substituted FIFO from hanging.
#[cfg(unix)]
fn open_file(root: &Path, path: &Path) -> std::io::Result<File> {
    use rustix::fs::{Mode, OFlags, openat};
    let mut folder = File::open(root)?;
    let mut parts = path.components().peekable();
    while let Some(Component::Normal(name)) = parts.next() {
        let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NONBLOCK | OFlags::NOFOLLOW;
        if parts.peek().is_none() {
            return Ok(File::from(openat(&folder, name, flags, Mode::empty())?));
        }
        folder = File::from(openat(
            &folder,
            name,
            flags | OFlags::DIRECTORY,
            Mode::empty(),
        )?);
    }
    Err(std::io::Error::from(std::io::ErrorKind::InvalidInput))
}

#[cfg(not(unix))]
fn open_file(root: &Path, path: &Path) -> std::io::Result<File> {
    let root = root.canonicalize()?;
    let candidate = root.join(path).canonicalize()?;
    if candidate == root.join(path) {
        File::open(candidate)
    } else {
        Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied))
    }
}

fn listed(root: &Path, path: &str) -> Result<bool> {
    let files = file_list(root, path)?;
    let present = paths(&files).any(|file| file == path);
    Ok(present)
}

pub fn preview(root: &Path, path: &str) -> Result<Preview> {
    let target = relative(path)?;
    if !listed(root, path)? {
        return Ok(Preview::Missing);
    }
    let file = match open_file(root, target) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Preview::Missing),
        Err(_) => return Ok(Preview::Unsupported),
    };
    let meta = file.metadata()?;
    if !meta.is_file() {
        return Ok(Preview::Unsupported);
    }
    let mut bytes = Vec::new();
    file.take((PREVIEW_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    let mut truncated = bytes.len() > PREVIEW_BYTES;
    bytes.truncate(PREVIEW_BYTES);
    let text = match std::str::from_utf8(&bytes) {
        Ok(text) => text,
        Err(error) if truncated && error.error_len().is_none() => {
            std::str::from_utf8(&bytes[..error.valid_up_to()])?
        }
        Err(_) => return Ok(Preview::Binary { bytes: meta.len() }),
    };
    if text.contains('\0') {
        return Ok(Preview::Binary { bytes: meta.len() });
    }
    let document = if target
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
    {
        let parsed = conclave::doc::parse(path, text);
        match (parsed.id, parsed.kind) {
            (Some(id), Some(kind))
                if document_path(root, &id).ok().flatten().as_deref() == Some(path) =>
            {
                Some(Document { id, kind })
            }
            _ => None,
        }
    } else {
        None
    };
    let end = text
        .match_indices('\n')
        .nth(PREVIEW_LINES - 1)
        .map_or(text.len(), |(i, _)| i);
    truncated |= end < text.len();
    Ok(Preview::Text {
        source: text[..end].into(),
        truncated,
        document,
    })
}

pub fn document_path(root: &Path, id: &str) -> Result<Option<String>> {
    let index = Index::build(root)?;
    Ok(crate::inbox::find(&index, id)
        .ok()
        .map(|doc| doc.path.clone()))
}

#[cfg(any(feature = "app", feature = "electron"))]
pub fn reveal(root: &Path, path: &str) -> Result<()> {
    let parent = root.canonicalize()?;
    let target = parent.join(relative(path)?);
    if !listed(root, path)?
        || target.canonicalize().ok().as_ref() != Some(&target)
        || !target.is_file()
    {
        bail!("The selected file is no longer available.");
    }
    let status = crate::runner::command(Path::new("open"))
        .arg("-R")
        .arg(&target)
        .status()?;
    if !status.success() {
        bail!("Could not show the file in Finder.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignored_files_and_paths_outside_the_checkout_are_unavailable() -> Result<()> {
        let repo = tempfile::tempdir()?;
        let root = repo.path();
        git(root, &["init", "-q"])?;
        std::fs::write(root.join(".gitignore"), "secret.txt\n")?;
        std::fs::write(root.join("secret.txt"), "secret")?;
        std::fs::write(root.join("README.md"), "# Test")?;
        assert!(list(root)?.iter().any(|entry| entry.path == "README.md"));
        assert!(!list(root)?.iter().any(|entry| entry.path == "secret.txt"));
        assert!(matches!(preview(root, "secret.txt")?, Preview::Missing));
        assert!(preview(root, "../secrets").is_err());
        assert!(preview(root, ".git/config").is_err());
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn the_preview_does_not_follow_tracked_symlinks() -> Result<()> {
        let repo = tempfile::tempdir()?;
        let outside = tempfile::NamedTempFile::new()?;
        git(repo.path(), &["init", "-q"])?;
        std::os::unix::fs::symlink(outside.path(), repo.path().join("linked.txt"))?;
        git(repo.path(), &["add", "linked.txt"])?;
        assert!(matches!(
            preview(repo.path(), "linked.txt")?,
            Preview::Unsupported
        ));
        Ok(())
    }
}
