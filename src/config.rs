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
    pub adr_dir: String,
    pub spec_dir: String,
    pub sprint_dir: String,
    pub adr_prefix: String,
    pub spec_prefix: String,
    pub sprint_prefix: String,
    /// Research sources the agent may use: docs, web, repo, github, tracker.
    pub sources: Vec<String>,
    /// Detected stack, informational.
    pub stack: Vec<String>,
}

impl Config {
    pub fn defaults(framework: &str, stack: Vec<String>) -> Self {
        Config {
            version: CONFIG_VERSION,
            lang: "es".into(),
            team_mode: "solo".into(),
            framework: framework.into(),
            adr_dir: "docs/adr".into(),
            spec_dir: "docs/specs".into(),
            sprint_dir: "docs/sprints".into(),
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
            .with_context(|| format!("no encuentro {} — corré `conclave init` primero", p.display()))?;
        toml::from_str(&raw).with_context(|| format!("{} no es un config válido", p.display()))
    }

    pub fn save(&self, root: &Path) -> Result<()> {
        std::fs::create_dir_all(root.join(DIR))?;
        let body = format!(
            "# Configuración de conclave. Editala a mano o corré `conclave init --force`.\n{}",
            toml::to_string_pretty(self)?
        );
        std::fs::write(root.join(CONFIG_FILE), body)?;
        Ok(())
    }

    pub fn dir_for(&self, kind: crate::doc::Kind) -> &str {
        match kind {
            crate::doc::Kind::Adr => &self.adr_dir,
            crate::doc::Kind::Spec => &self.spec_dir,
            crate::doc::Kind::Sprint => &self.sprint_dir,
        }
    }

    pub fn prefix_for(&self, kind: crate::doc::Kind) -> &str {
        match kind {
            crate::doc::Kind::Adr => &self.adr_prefix,
            crate::doc::Kind::Spec => &self.spec_prefix,
            crate::doc::Kind::Sprint => &self.sprint_prefix,
        }
    }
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
