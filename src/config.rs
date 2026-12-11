use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DIR: &str = ".conclave";
pub const CONFIG_FILE: &str = ".conclave/config.toml";
pub const INDEX_FILE: &str = ".conclave/memory.idx";
pub const CONFIG_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Config {
    pub version: u32,
    /// Language of the prose inside documents (headings stay in English).
    pub lang: String,
    /// "solo" or "team".
    pub team_mode: String,
    /// Detected SDD framework: none | openspec | spec-kit | gsd.
    pub framework: String,
    #[serde(default = "default_idea_dir")]
    pub idea_dir: String,
    pub adr_dir: String,
    pub spec_dir: String,
    pub sprint_dir: String,
    #[serde(default = "default_idea_prefix")]
    pub idea_prefix: String,
    pub adr_prefix: String,
    pub spec_prefix: String,
    pub sprint_prefix: String,
    /// Research sources the agent may use: docs, web, repo, github, tracker.
    pub sources: Vec<String>,
    /// Detected stack, informational.
    pub stack: Vec<String>,
}

/// Configs written before the `idea` kind existed have no idea_* keys.
fn default_idea_dir() -> String {
    "docs/ideas".into()
}

fn default_idea_prefix() -> String {
    "IDEA".into()
}

impl Config {
    pub fn defaults(framework: &str, stack: Vec<String>) -> Self {
        Config {
            version: CONFIG_VERSION,
            lang: "en".into(),
            team_mode: "solo".into(),
            framework: framework.into(),
            idea_dir: default_idea_dir(),
            adr_dir: "docs/adr".into(),
            spec_dir: "docs/specs".into(),
            sprint_dir: "docs/sprints".into(),
            idea_prefix: default_idea_prefix(),
            adr_prefix: "ADR".into(),
            spec_prefix: "SPEC".into(),
            sprint_prefix: "SPRINT".into(),
            sources: vec!["docs".into(), "web".into(), "repo".into(), "github".into(), "tracker".into()],
            stack,
        }
    }

    pub fn load(root: &Path) -> Result<Self> {
        let p = root.join(CONFIG_FILE);
        let raw = std::fs::read_to_string(&p)
            .with_context(|| format!("cannot find {} — run `conclave init` first", p.display()))?;
        toml::from_str(&raw).with_context(|| format!("{} is not a valid config", p.display()))
    }

    pub fn save(&self, root: &Path) -> Result<()> {
        std::fs::create_dir_all(root.join(DIR))?;
        let body = format!(
            "# conclave configuration. Edit it by hand or run `conclave init --force`.\n{}",
            toml::to_string_pretty(self)?
        );
        std::fs::write(root.join(CONFIG_FILE), body)?;
        Ok(())
    }

    /// Set the repo up with this config: write it, keep the local memory out of git and build
    /// the memory. Returns whether `.gitignore` changed, and the memory.
    pub fn install(&self, root: &Path) -> Result<(bool, crate::index::Index)> {
        self.save(root)?;
        let ignored = ensure_gitignore(root)?;
        let idx = crate::index::Index::build(root)?;
        idx.save(root)?;
        Ok((ignored, idx))
    }

    pub fn dir_for(&self, kind: crate::doc::Kind) -> &str {
        match kind {
            crate::doc::Kind::Idea => &self.idea_dir,
            crate::doc::Kind::Adr => &self.adr_dir,
            crate::doc::Kind::Spec => &self.spec_dir,
            crate::doc::Kind::Sprint => &self.sprint_dir,
        }
    }

    pub fn prefix_for(&self, kind: crate::doc::Kind) -> &str {
        match kind {
            crate::doc::Kind::Idea => &self.idea_prefix,
            crate::doc::Kind::Adr => &self.adr_prefix,
            crate::doc::Kind::Spec => &self.spec_prefix,
            crate::doc::Kind::Sprint => &self.sprint_prefix,
        }
    }
}

/// Add the local memory to `.gitignore` unless it is there. Returns whether the file changed.
fn ensure_gitignore(root: &Path) -> Result<bool> {
    let p = root.join(".gitignore");
    let cur = match std::fs::read_to_string(&p) {
        Ok(cur) => cur,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e).with_context(|| format!("cannot read {}", p.display())),
    };
    if cur.lines().any(|l| l.trim() == INDEX_FILE || l.trim() == "/.conclave/memory.idx") {
        return Ok(false);
    }
    let sep = if cur.is_empty() || cur.ends_with('\n') { "" } else { "\n" };
    std::fs::write(&p, format!("{cur}{sep}# conclave local memory (regenerate with `conclave scan`)\n{INDEX_FILE}\n"))?;
    Ok(true)
}

/// Repo root: nearest ancestor with .git or .conclave, else the current dir.
pub fn find_root() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for dir in cwd.ancestors() {
        if dir.join(".git").exists() || dir.join(DIR).exists() {
            return dir.to_path_buf();
        }
    }
    cwd
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::Kind;

    #[test]
    fn config_without_idea_keys_gets_the_idea_defaults() {
        let mut table = toml::Table::try_from(Config::defaults("none", vec![])).unwrap();
        table.remove("idea_dir");
        table.remove("idea_prefix");
        let cfg: Config = toml::from_str(&table.to_string()).unwrap();
        assert_eq!((cfg.dir_for(Kind::Idea), cfg.prefix_for(Kind::Idea)), ("docs/ideas", "IDEA"));
    }
}
