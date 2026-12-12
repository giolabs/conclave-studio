//! Design after the discovery: the Designer runs the plugin's `design` skill in the PO's own
//! Claude Code, draws in Pencil or Claude Design, or only writes prompts, and keeps
//! `docs/design/screens.md` current. Studio follows the run by reading those files.

use anyhow::{Context, Result, bail};
use conclave::doc;
use serde::{Deserialize, Serialize};
use std::path::{Component, Path};

/// The skill the Designer follows, shipped with the plugin and built into Studio.
const SKILL: &str = include_str!("../../../skills/design/SKILL.md");

pub const DESIGN_DIR: &str = "docs/design";
pub const TOOLS: [&str; 3] = ["pencil", "claude-design", "prompts"];

/// What the PO chooses before the Designer starts.
#[derive(Debug, Clone, Deserialize)]
pub struct DesignBrief {
    /// pencil | claude-design | prompts
    pub tool: String,
    /// Web app, Mobile first or Both, in the PO's words.
    pub platform: String,
    pub dark: bool,
    /// Links or notes about references, free text.
    #[serde(default)]
    pub references: String,
}

/// The Designer's prompt: the brief, then the skill to follow.
pub fn prompt(brief: &DesignBrief) -> Result<String> {
    if !TOOLS.contains(&brief.tool.as_str()) {
        bail!("the tool must be one of: {}", TOOLS.join(", "));
    }
    let themes = if brief.dark { "light and dark" } else { "light only" };
    let references = if brief.references.trim().is_empty() { "none" } else { brief.references.trim() };
    Ok(format!(
        "Design this product, following the skill below.\n\n\
         ## Brief\n- Tool: {}\n- Platform: {}\n- Themes: {themes}\n- References: {references}\n\n\
         The PO answers in Conclave Studio, so every question goes through AskUserQuestion.\n\n---\n\n{}",
        brief.tool,
        brief.platform.trim(),
        doc::split_frontmatter(SKILL).1.trim()
    ))
}

/// Whether this Mac has the Pencil app (its MCP server reaches Claude Code while it is open)
/// or the pen CLI on PATH.
#[derive(Debug, Clone, Serialize)]
pub struct Tools {
    pub pencil_app: bool,
    pub pen_cli: bool,
}

const PENCIL_APPS: [&str; 3] = ["Pen.app", "Pencil.app", "pen.dev.app"];

pub fn tools() -> Tools {
    let mut dirs = vec![std::path::PathBuf::from("/Applications")];
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(Path::new(&home).join("Applications"));
    }
    let pencil_app = dirs.iter().any(|d| PENCIL_APPS.iter().any(|a| d.join(a).is_dir()));
    let pen_cli = std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join("pen").is_file()));
    Tools { pencil_app, pen_cli }
}

/// One row of `docs/design/screens.md`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Screen {
    pub name: String,
    /// Repo-relative path of the prompt.
    pub prompt: String,
    /// waiting | drawing | review | approved | changes
    pub status: String,
    /// A repo-relative PNG (Pencil) or a URL (Claude Design), if any.
    pub link: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesignState {
    pub system: bool,
    pub architecture: bool,
    pub screens: Vec<Screen>,
    /// The newest document of the design, to show while the Designer writes.
    pub preview: Option<crate::discovery::Preview>,
    /// `[?]` markers left in the design documents.
    pub open_questions: usize,
    /// Every screen on the map is approved.
    pub finished: bool,
}

/// Read the design's progress from the files the Designer wrote.
pub fn state(root: &Path) -> Result<DesignState> {
    let dir = root.join(DESIGN_DIR);
    let system = dir.join("design-system.md").is_file();
    let architecture = dir.join("architecture.md").is_file();
    let screens = match crate::discovery::read_if_there(&dir.join("screens.md"))? {
        Some(text) => parse_screens(&text),
        None => Vec::new(),
    };
    let docs = design_docs(&dir)?;
    let open_questions = docs.iter().map(|(_, t)| t.matches("[?]").count()).sum();
    let preview = crate::discovery::newest_of(root, &docs)?;
    let finished = !screens.is_empty() && screens.iter().all(|s| s.status == "approved");
    Ok(DesignState { system, architecture, screens, preview, open_questions, finished })
}

/// The markdown files under docs/design and docs/design/prompts, with their text.
fn design_docs(dir: &Path) -> Result<Vec<(std::path::PathBuf, String)>> {
    let mut out = Vec::new();
    for d in [dir.to_path_buf(), dir.join("prompts")] {
        if !d.is_dir() {
            continue;
        }
        for entry in std::fs::read_dir(&d).with_context(|| format!("cannot read {}", d.display()))? {
            let path = entry.with_context(|| format!("cannot read {}", d.display()))?.path();
            if path.extension().is_some_and(|e| e == "md") {
                let text = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", path.display()))?;
                out.push((path, text));
            }
        }
    }
    Ok(out)
}

/// The rows of the screens table; the header and separator rows are skipped.
pub fn parse_screens(text: &str) -> Vec<Screen> {
    text.lines()
        .filter_map(|l| l.trim().strip_prefix('|')?.strip_suffix('|').map(|r| r.split('|').map(str::trim).collect::<Vec<_>>()))
        .filter(|cells| cells.len() >= 3 && !cells[0].eq_ignore_ascii_case("screen") && !cells[0].starts_with("---"))
        .map(|cells| Screen {
            name: cells[0].to_string(),
            prompt: format!("{DESIGN_DIR}/{}", cells[1].trim_start_matches("./")),
            status: cells[2].to_ascii_lowercase(),
            link: cells.get(3).filter(|l| !l.is_empty()).map(|l| l.to_string()),
        })
        .collect()
}

/// A screen image the Designer exported, as a data URL the window can show. Only PNGs inside
/// the repo are read.
pub fn image(root: &Path, rel: &str) -> Result<String> {
    let p = inside(rel, "", ".png")?;
    let bytes = std::fs::read(root.join(p)).with_context(|| format!("cannot read {rel}"))?;
    Ok(format!("data:image/png;base64,{}", base64(&bytes)))
}

/// The text of a screen's prompt, to copy. Only markdown under docs/design is read.
pub fn prompt_text(root: &Path, rel: &str) -> Result<String> {
    let p = inside(rel, DESIGN_DIR, ".md")?;
    std::fs::read_to_string(root.join(p)).with_context(|| format!("cannot read {rel}"))
}

/// `rel` as a path inside the repo, under `under`, ending in `ext`.
fn inside<'a>(rel: &'a str, under: &str, ext: &str) -> Result<&'a Path> {
    let p = Path::new(rel);
    let plain = p.is_relative() && p.components().all(|c| matches!(c, Component::Normal(_)));
    if !plain || !rel.ends_with(ext) || !p.starts_with(under) {
        bail!("{rel} is not a {ext} file inside the repository");
    }
    Ok(p)
}

fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk.iter().enumerate().fold(0u32, |n, (i, b)| n | (u32::from(*b) << (16 - 8 * i)));
        for i in 0..4 {
            let c = if i <= chunk.len() { ABC[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' };
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_screens_table_is_read_row_by_row() {
        let t = "# Screens\n\n| Screen | Prompt | Status | Link |\n|---|---|---|---|\n| Clinic agenda | prompts/clinic-agenda.md | Approved | design/screens/clinic-agenda.png |\n| Pay deposit | prompts/pay-deposit.md | waiting | |\n";
        let s = parse_screens(t);
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].prompt, "docs/design/prompts/clinic-agenda.md");
        assert_eq!(s[0].status, "approved");
        assert_eq!(s[0].link.as_deref(), Some("design/screens/clinic-agenda.png"));
        assert_eq!(s[1].link, None);
    }

    #[test]
    fn the_prompt_names_the_tool_and_refuses_unknown_ones() {
        let mut b = DesignBrief { tool: "pencil".into(), platform: "Both".into(), dark: true, references: String::new() };
        let p = prompt(&b).unwrap();
        assert!(p.contains("- Tool: pencil") && p.contains("light and dark") && p.contains("## 1. Design system"));
        b.tool = "figma".into();
        assert!(prompt(&b).is_err());
    }

    #[test]
    fn images_are_pngs_inside_the_repo_as_data_urls() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
        let root = std::env::temp_dir();
        assert!(image(&root, "../x.png").is_err());
        assert!(image(&root, "notes.md").is_err());
        assert!(prompt_text(&root, "README.md").is_err());
        assert!(prompt_text(&root, "docs/design/../../x.md").is_err());
    }
}
