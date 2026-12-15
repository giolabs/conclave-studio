//! Discovery for a repo that does not say enough to plan: the PM runs the plugin's
//! `discovery` skill in the PO's own Claude Code, asks through the permission bridge, and
//! writes the product documents under `docs/product/`. Studio follows the run by reading
//! those files; it never writes them itself.

pub mod budget;
pub mod recovery;

use crate::onboarding::{self, InitOptions};
use crate::runner;
use crate::team::{BotDef, Runtime};
use anyhow::{Context, Result, bail};
use conclave::config::CONFIG_FILE;
use conclave::doc::{self, Kind};
use conclave::docmap::{PRODUCT_DIR, PRODUCT_DOCS};
use conclave::index::Index;
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

/// The skill the PM follows, shipped with the plugin and built into Studio.
const SKILL: &str = include_str!("../../../skills/discovery/SKILL.md");

/// What the PO tells the PM before the discovery starts.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Brief {
    pub idea: String,
    /// The kind of product, in the PO's words: SaaS B2B, Marketplace, Consumer app ...
    pub kind: String,
    /// technical | somewhat | not technical
    pub profile: String,
    /// Language of the documents: en | es.
    pub lang: String,
    /// Repo-relative markdown files the PO chose as input.
    #[serde(default)]
    pub inputs: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Template { Balanced, MaxQuality }

impl From<Template> for crate::models::Template {
    fn from(value: Template) -> Self {
        match value {
            Template::Balanced => Self::Balanced,
            Template::MaxQuality => Self::MaxQuality,
        }
    }
}

pub const PROFILES: [&str; 3] = ["technical", "somewhat", "not technical"];

/// A path the PO picked from the document map: relative, inside the repo, markdown.
fn input_path(root: &Path, raw: &str) -> Result<String> {
    let p = Path::new(raw);
    let inside = p.is_relative() && p.components().all(|c| matches!(c, Component::Normal(_)));
    if !inside || !raw.ends_with(".md") || !root.join(p).is_file() {
        bail!("{raw} is not a markdown file inside the repository");
    }
    Ok(raw.to_string())
}

fn check(root: &Path, brief: &Brief) -> Result<Vec<String>> {
    if brief.idea.trim().is_empty() {
        bail!("write the idea in a few sentences first");
    }
    if !PROFILES.contains(&brief.profile.as_str()) {
        bail!("the profile must be one of: {}", PROFILES.join(", "));
    }
    brief.inputs.iter().map(|i| input_path(root, i)).collect()
}

/// The skill without its frontmatter: the instructions the PM reads.
fn skill_body() -> &'static str {
    doc::split_frontmatter(SKILL).1.trim()
}

/// The PM's prompt: the brief, then the skill to follow.
pub fn prompt(root: &Path, brief: &Brief) -> Result<String> {
    let inputs = check(root, brief)?;
    let listed = if inputs.is_empty() { "none".to_string() } else { inputs.join(", ") };
    Ok(format!(
        "Run a discovery for this repository, following the skill below.\n\n\
         ## Brief\n- Idea: {}\n- Kind of product: {}\n- How technical the questions are: {}\n- Inputs: {listed}\n\n\
         The PO answers in Conclave Studio, so every question goes through AskUserQuestion.\n\n---\n\n{}",
        brief.idea.trim(),
        brief.kind.trim(),
        brief.profile,
        skill_body()
    ))
}

/// Set conclave up with its defaults and the brief's language when the repo has no config,
/// since the discovery writes an idea and ADRs. Returns whether it did.
pub fn ensure_setup(root: &Path, lang: &str) -> Result<bool> {
    if root.join(CONFIG_FILE).exists() {
        return Ok(false);
    }
    let options = InitOptions { lang: Some(lang.to_string()), ..InitOptions::default() };
    onboarding::init(root, options)?;
    Ok(true)
}

/// The Designer's existing approval flow uses the Claude Code bridge.
/// Discovery configures its Codex question tool separately.
pub fn for_questions(mut def: BotDef) -> BotDef {
    if def.runtime != Runtime::Claude {
        def.runtime = Runtime::Claude;
        def.model = None;
        def.effort = None;
    }
    def
}

/// Where new projects go by default: the first of ~/Code, ~/Developer, ~/Projects that
/// exists, else the home folder.
pub fn projects_dir() -> Result<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).context("HOME is not set")?;
    Ok(["Code", "Developer", "Projects"].iter().map(|d| home.join(d)).find(|d| d.is_dir()).unwrap_or(home))
}

/// Create `parent/name` for a new project, with `git init` when asked. Returns its path.
pub fn create_project(parent: &Path, name: &str, git_init: bool) -> Result<PathBuf> {
    let name = name.trim();
    let plain = !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) && !name.starts_with('.');
    if !plain {
        bail!("use letters, digits, dashes, dots or underscores for the project name");
    }
    if !parent.is_dir() {
        bail!("{} is not a folder", parent.display());
    }
    let dir = parent.join(name);
    if dir.exists() {
        bail!("{} already exists; open it as a project you have", dir.display());
    }
    std::fs::create_dir(&dir).with_context(|| format!("cannot create {}", dir.display()))?;
    if git_init {
        git_init_in(&dir)?;
    }
    Ok(dir)
}

fn git_init_in(dir: &Path) -> Result<()> {
    let out = runner::command(Path::new("git")).args(["init", "-q"]).current_dir(dir).output().context("cannot run git")?;
    if !out.status.success() {
        bail!("git init failed: {}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}

/// One product document and whether the PM has written it.
#[derive(Debug, Clone, Serialize)]
pub struct Phase {
    pub file: String,
    pub written: bool,
}

/// A research track of the discovery, done when its section is in discovery.md.
#[derive(Debug, Clone, Serialize)]
pub struct Track {
    pub heading: &'static str,
    pub done: bool,
}

const TRACKS: [&str; 5] = ["Competitors", "Trade-offs", "Grey zones", "Growth", "Must-haves"];

/// The most recently written product document, as the preview shows it.
#[derive(Debug, Clone, Serialize)]
pub struct Preview {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveryState {
    pub phases: Vec<Phase>,
    pub tracks: Vec<Track>,
    pub preview: Option<Preview>,
    /// `[?]` markers and unchecked questions left in the product documents.
    pub open_questions: usize,
    pub epics: usize,
    pub sprints: usize,
    pub idea: Option<String>,
    pub proposed_adrs: Vec<String>,
    /// Every product document is written.
    pub finished: bool,
}

/// Longest preview sent to the window; product documents are short, this only caps a runaway one.
const PREVIEW_BYTES: usize = 24_000;

/// Read the discovery's progress from the files it wrote.
pub fn state(root: &Path) -> Result<DiscoveryState> {
    let dir = root.join(PRODUCT_DIR);
    let mut texts = Vec::new();
    let mut phases = Vec::new();
    for name in PRODUCT_DOCS {
        let path = dir.join(name);
        let text = read_if_there(&path)?;
        phases.push(Phase { file: format!("{PRODUCT_DIR}/{name}"), written: text.is_some() });
        texts.push((name, path, text));
    }
    let discovery = texts[0].2.as_deref().unwrap_or("");
    let scrum = texts[5].2.as_deref().unwrap_or("");
    let tracks = TRACKS.iter().map(|h| Track { heading: h, done: has_heading(discovery, h) }).collect();
    let open_questions = texts.iter().filter_map(|t| t.2.as_deref()).map(open_in).sum();
    let written: Vec<(PathBuf, String)> = texts.iter().filter_map(|t| t.2.clone().map(|x| (t.1.clone(), x))).collect();
    let preview = newest_of(root, &written)?;
    let (idea, proposed_adrs) = docs_of_discovery(root)?;
    let finished = phases.iter().all(|p| p.written);
    let (epics, sprints) = (count_prefixed(scrum, "### EP-"), count_prefixed(scrum, "### Sprint "));
    Ok(DiscoveryState { phases, tracks, preview, open_questions, epics, sprints, idea, proposed_adrs, finished })
}

pub(crate) fn read_if_there(path: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("cannot read {}", path.display())),
    }
}

fn has_heading(text: &str, heading: &str) -> bool {
    text.lines().any(|l| l.trim().strip_prefix("## ").is_some_and(|h| h.trim().eq_ignore_ascii_case(heading)))
}

fn count_prefixed(text: &str, prefix: &str) -> usize {
    text.lines().filter(|l| l.trim_start().starts_with(prefix)).count()
}

/// Grey zones left: lines with a `[?]` marker or an unchecked question.
fn open_in(text: &str) -> usize {
    text.lines().filter(|l| doc::strip_inline_code(l).contains("[?]") || l.trim_start().starts_with("- [ ]")).count()
}

/// The most recently written of `docs`, as the preview shows it, with a repo-relative path.
pub(crate) fn newest_of(root: &Path, docs: &[(PathBuf, String)]) -> Result<Option<Preview>> {
    let mut best: Option<(SystemTime, &(PathBuf, String))> = None;
    for d in docs {
        let modified = std::fs::metadata(&d.0).and_then(|m| m.modified()).with_context(|| format!("cannot read {}", d.0.display()))?;
        if best.as_ref().is_none_or(|(when, _)| modified > *when) {
            best = Some((modified, d));
        }
    }
    Ok(best.map(|(_, (path, text))| {
        let cut = text.char_indices().map(|(i, _)| i).take_while(|i| *i <= PREVIEW_BYTES).last().unwrap_or(0);
        let text = if text.len() > PREVIEW_BYTES { &text[..cut] } else { text.as_str() };
        let rel = path.strip_prefix(root).unwrap_or(path).to_string_lossy().into_owned();
        Preview { path: rel, text: text.to_string() }
    }))
}

/// The first idea in the repo and every ADR still proposed: what the discovery leaves to accept.
fn docs_of_discovery(root: &Path) -> Result<(Option<String>, Vec<String>)> {
    if !root.join(CONFIG_FILE).exists() {
        return Ok((None, Vec::new()));
    }
    let index = Index::build(root)?;
    let idea = index.of_kind(Kind::Idea).iter().filter_map(|d| d.id.clone()).min();
    let mut adrs: Vec<String> = index.of_kind(Kind::Adr).iter().filter(|d| d.status.as_deref() == Some("proposed")).filter_map(|d| d.id.clone()).collect();
    adrs.sort();
    Ok((idea, adrs))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("conclave-discovery-{name}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).unwrap();
        }
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn brief(inputs: &[&str]) -> Brief {
        Brief { idea: "Booking for vet clinics".into(), kind: "SaaS B2B".into(), profile: "somewhat".into(), lang: "es".into(), inputs: inputs.iter().map(|s| s.to_string()).collect() }
    }

    #[test]
    fn the_prompt_carries_the_brief_and_the_skill_without_frontmatter() {
        let root = scratch("prompt");
        std::fs::create_dir_all(root.join("docs/notes")).unwrap();
        std::fs::write(root.join("docs/notes/clinics.md"), "notes").unwrap();
        let p = prompt(&root, &brief(&["docs/notes/clinics.md"])).unwrap();
        assert!(p.contains("- Idea: Booking for vet clinics"));
        assert!(p.contains("- Inputs: docs/notes/clinics.md"));
        assert!(p.contains("## Gate after every document"));
        assert!(!p.contains("argument-hint"));
    }

    #[test]
    fn inputs_must_be_markdown_inside_the_repo() {
        let root = scratch("inputs");
        assert!(prompt(&root, &brief(&["../secrets.md"])).is_err());
        assert!(prompt(&root, &brief(&["missing.md"])).is_err());
        let mut b = brief(&[]);
        b.profile = "expert".into();
        assert!(prompt(&root, &b).is_err());
    }

    #[test]
    fn state_follows_the_files_the_pm_wrote() {
        let root = scratch("state");
        let dir = root.join(PRODUCT_DIR);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("discovery.md"), "# D\n\n## Competitors\nx\n## Grey zones\n- [ ] Who pays the fee?\n  - a) Clinic ★\n").unwrap();
        std::fs::write(dir.join("scrum.md"), "## Epics\n### EP-1 · Booking\n### EP-2 · Agenda\n## Sprints\n### Sprint 1 · Booking\nEpics: EP-1\n").unwrap();
        let s = state(&root).unwrap();
        assert_eq!(s.phases.iter().filter(|p| p.written).count(), 2);
        assert!(s.tracks.iter().find(|t| t.heading == "Competitors").unwrap().done);
        assert!(!s.tracks.iter().find(|t| t.heading == "Growth").unwrap().done);
        assert_eq!((s.epics, s.sprints, s.open_questions), (2, 1, 1));
        assert!(!s.finished);
        assert!(s.preview.is_some());
    }

    #[test]
    fn a_new_project_gets_its_folder_and_git() {
        let parent = scratch("create");
        let dir = create_project(&parent, "vetbook", true).unwrap();
        assert!(dir.join(".git").is_dir());
        assert!(create_project(&parent, "vetbook", false).is_err());
        assert!(create_project(&parent, "../up", false).is_err());
    }
}
