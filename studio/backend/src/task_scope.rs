//! Local file permissions for a single confirmed implementation task.

#[cfg(any(feature = "app", feature = "electron"))]
use crate::{dispatch, inbox};
use anyhow::{Context, Result, ensure};
#[cfg(any(feature = "app", feature = "electron"))]
use conclave::{doc::Kind, index::Index};
use std::collections::BTreeMap;
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};

pub const KEEP_PLAN: &str = "Keep the approved plan";
pub const PAUSE_FOR_REVISION: &str = "Pause for revision";
pub const WAITING_ON_REVISION: &str = "The task is paused for a SPEC or ADR revision.";

#[derive(Clone, Debug)]
pub struct TaskScope {
    cwd: PathBuf,
    launch_path: PathBuf,
    documents: BTreeMap<String, String>,
}

impl TaskScope {
    #[cfg(any(feature = "app", feature = "electron"))]
    pub fn new(repo: &Path, checkout: &Path, task: &str) -> Result<Self> {
        let (id, _) = dispatch::split_task(task)?;
        let index = Index::build(repo)?;
        let spec = inbox::find(&index, id)?;
        let mut documents = BTreeMap::from([(id.to_owned(), spec.path.clone())]);
        for id in spec.fm("adrs").unwrap_or_default().split(',').map(str::trim).filter(|id| !id.is_empty()) {
            if let Some(adr) = index.by_id(id).filter(|doc| doc.kind == Some(Kind::Adr)) {
                documents.insert(id.to_owned(), adr.path.clone());
            }
        }
        let cwd = checkout.canonicalize()?;
        ensure!(cwd != repo.canonicalize()?, "A task must run in its own Git worktree.");
        Ok(Self { cwd, launch_path: checkout.to_path_buf(), documents })
    }

    #[cfg(any(feature = "app", feature = "electron"))]
    pub fn prompt(&self) -> String {
        let refs = self.documents.keys().map(String::as_str).collect::<Vec<_>>().join(", ");
        format!("\n\nWork within the assigned SPEC and its linked ADRs: {refs}. Use file editing tools in this worktree. Do not edit these governing documents in this run. If a needed change conflicts with one of them, stop before making that change and call AskUserQuestion. Set the header to exactly one document ID from this list. In the question name the rule or acceptance criterion, explain the conflict and list the affected files. Use exactly the option labels `Keep the approved plan` and `Pause for revision`. Write the question and option descriptions in the user’s language. Wait for the Product Owner; a revision request is not permission to edit the documents here. Commit all task changes locally before finishing. Do not publish the branch.")
    }

    pub fn allows_question(&self, questions: &[crate::event::Question]) -> bool {
        !questions.is_empty() && questions.iter().all(|q| self.documents.contains_key(q.header.trim())
            && !q.question.trim().is_empty() && !q.multi_select && q.options.len() == 2
            && [KEEP_PLAN, PAUSE_FOR_REVISION].iter().all(|label| q.options.iter().any(|option| option.label == *label)))
    }

    pub fn documents(&self) -> impl Iterator<Item = &str> {
        self.documents.values().map(String::as_str)
    }

    pub fn permits_write(&self, path: &str) -> Result<()> {
        let path = Path::new(path);
        let relative = if path.is_absolute() {
            path.strip_prefix(&self.cwd).or_else(|_| path.strip_prefix(&self.launch_path)).context("The edit is outside the task worktree.")?
        } else {
            path
        };
        ensure!(!relative.as_os_str().is_empty() && relative.components().all(|c| matches!(c, Component::Normal(_))),
            "The edit must name a file inside the task worktree.");
        ensure!(!relative.components().any(|c| c.as_os_str().eq_ignore_ascii_case(".git"))
            && !relative.components().next().is_some_and(|c| c.as_os_str().eq_ignore_ascii_case(".conclave")),
            "Git and Studio metadata cannot be edited by a task.");
        ensure!(!self.documents().any(|doc| relative.to_string_lossy().eq_ignore_ascii_case(doc)),
            "This file governs the task. Report the deviation with AskUserQuestion.");
        let mut resolved = self.cwd.clone();
        let mut parts = relative.components().peekable();
        while let Some(component) = parts.next() {
            resolved.push(component);
            match std::fs::symlink_metadata(&resolved) {
                Ok(meta) if parts.peek().is_some() => {
                    ensure!(meta.is_dir() && !meta.is_symlink(), "The edit crosses a symbolic link or a non-directory.");
                }
                Ok(meta) => ensure!(meta.is_file() && !meta.is_symlink() && meta.nlink() == 1,
                    "The edit must target a regular file without links."),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
                Err(error) => return Err(error.into()),
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_edit_policy_checks_real_files_links_and_governing_documents() {
        let scratch = std::env::temp_dir().join(format!("conclave-task-scope-{}", std::process::id()));
        let checkout = scratch.join("checkout");
        let outside = scratch.join("outside");
        std::fs::create_dir_all(&checkout).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("config.ts"), "outside").unwrap();
        std::os::unix::fs::symlink(&outside, checkout.join("symlink")).unwrap();
        std::fs::hard_link(outside.join("config.ts"), checkout.join("hardlink")).unwrap();
        let scope = TaskScope {
            cwd: checkout.canonicalize().unwrap(), launch_path: checkout.clone(),
            documents: BTreeMap::from([("ADR-0001".into(), "docs/adr/ADR-0001.md".into())]),
        };
        assert!(scope.permits_write("apps/web/next.config.ts").is_ok());
        assert!(scope.permits_write(checkout.join("src/app.ts").to_str().unwrap()).is_ok());
        for path in ["../outside/config.ts", "symlink/config.ts", "hardlink", ".git", ".conclave/studio/config", "docs/adr/ADR-0001.md"] {
            assert!(scope.permits_write(path).is_err(), "accepted {path}");
        }
        assert!(scope.permits_write(outside.join("config.ts").to_str().unwrap()).is_err());
        let question = |header: &str| crate::event::Question {
            question: "This would conflict with the accepted approach. Shall we revise it?".into(),
            header: header.into(), multi_select: false,
            options: [KEEP_PLAN, PAUSE_FOR_REVISION].map(|label| crate::event::QuestionOption { label: label.into(), description: String::new() }).into(),
        };
        assert!(scope.allows_question(&[question("ADR-0001")]));
        assert!(!scope.allows_question(&[question("ADR-0002")]));
        std::fs::remove_dir_all(scratch).unwrap();
    }
}
