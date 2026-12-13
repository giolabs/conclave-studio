//! `conclave import scrum`: a one-time migration of the Scrum "Conclave" plugin's `conclave/`
//! folder into conclave documents.
//!
//! ADRs become conclave ADRs, each story with its acceptance file becomes a spec, and each
//! sprint's `meta.md` becomes a sprint. Numbers are kept (`ADR-001` → `ADR-0001`, `FS-005` →
//! `SPEC-0005`, `SPRINT-000` → `SPRINT-0000`) and every reference in the converted bodies is
//! renamed. What the plugin did not record becomes a `[?]` grey zone for the PO, and grey
//! zones the plugin listed become open questions.
//!
//! Nothing lands in a final status (R-0001-3): an accepted ADR comes in as `proposed`, a ready
//! story as a `draft` spec, an active sprint as `planned`, with the old status kept in
//! `imported_status` so a person can accept them again. The source files are never touched;
//! each new document names its source in `imported_from`.

use crate::config::Config;
use crate::doc::{self, Kind, split_frontmatter};
use crate::templates::slugify;
use anyhow::{Context, Result, bail};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;

const ADR_DIR: &str = "conclave/product/adr";
const SPRINTS_DIR: &str = "conclave/sprints";

/// One document the import writes.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Converted {
    pub from: String,
    pub to: String,
    pub id: String,
    pub kind: Kind,
    /// Already imported from the same source: written again only with `force`.
    pub exists: bool,
    /// The new document's text.
    #[serde(skip)]
    pub content: String,
}

/// A source file of the plugin, read.
struct Source {
    path: String,
    /// The plugin's id (`ADR-001`, `FS-005`, `SPRINT-000`).
    id: String,
    fm: BTreeMap<String, serde_yaml::Value>,
    body: String,
}

impl Source {
    fn read(root: &Path, path: &str) -> Result<Source> {
        let raw = std::fs::read_to_string(root.join(path)).with_context(|| format!("cannot read {path}"))?;
        let (fm_raw, body) = split_frontmatter(&raw);
        let fm: BTreeMap<String, serde_yaml::Value> = if fm_raw.trim().is_empty() { BTreeMap::new() } else { serde_yaml::from_str(fm_raw).with_context(|| format!("{path}: invalid frontmatter"))? };
        let id = fm.get("id").and_then(|v| v.as_str()).map(str::to_string).with_context(|| format!("{path}: no `id` in the frontmatter"))?;
        Ok(Source { path: path.to_string(), id, fm, body: body.to_string() })
    }

    fn text(&self, key: &str) -> Option<&str> {
        self.fm.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
    }

    fn list(&self, key: &str) -> Vec<String> {
        match self.fm.get(key) {
            Some(serde_yaml::Value::Sequence(s)) => s.iter().filter_map(|v| v.as_str()).map(str::to_string).collect(),
            _ => vec![],
        }
    }

    /// The source file's own slug (`ADR-001-monorepo-x.md` → `monorepo-x`), else the title's.
    fn slug(&self) -> String {
        let name = self.path.rsplit('/').next().unwrap_or_default().trim_end_matches(".md");
        match name.strip_prefix(&self.id).map(|s| s.trim_start_matches('-')) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => slugify(&self.title()),
        }
    }

    fn title(&self) -> String {
        let h1 = self.body.lines().find_map(|l| l.trim().strip_prefix("# ")).unwrap_or_default();
        let t = self.text("title").unwrap_or(h1);
        t.strip_prefix(&self.id).map_or(t, |r| r.trim_start_matches(':').trim()).to_string()
    }
}

/// Whether the repo has the plugin's folder.
pub fn detected(root: &Path) -> bool {
    root.join(ADR_DIR).is_dir() || root.join(SPRINTS_DIR).is_dir()
}

/// The documents the import would write. Fails on an id that a document not imported from the
/// same source already uses.
pub fn plan(root: &Path, cfg: &Config) -> Result<Vec<Converted>> {
    if !detected(root) {
        bail!("no Scrum plugin folder here: expected {ADR_DIR}/ or {SPRINTS_DIR}/");
    }
    let adrs = read_dir_md(root, ADR_DIR)?;
    let sprints = sprint_dirs(root)?;
    let mut stories = vec![];
    for s in &sprints {
        stories.extend(read_dir_md(root, &format!("{SPRINTS_DIR}/{s}/stories"))?);
    }
    let ids = Ids::new(cfg, &adrs, &stories, &sprints, root)?;
    let lang = cfg.lang.as_str();
    let mut out = vec![];
    for a in &adrs {
        let specs = stories.iter().filter(|s| s.list("adrs").contains(&a.id)).map(|s| ids.rename(&s.id)).collect();
        out.push(ids.converted(root, Kind::Adr, a, adr(a, &ids, specs))?);
    }
    for s in &stories {
        let ac = acceptance(root, s)?;
        out.push(ids.converted(root, Kind::Spec, s, spec(s, ac.as_ref(), &ids, lang))?);
    }
    for s in &sprints {
        let meta = Source::read(root, &format!("{SPRINTS_DIR}/{s}/meta.md"))?;
        let mine: Vec<&Source> = stories.iter().filter(|st| st.path.starts_with(&format!("{SPRINTS_DIR}/{s}/"))).collect();
        out.push(ids.converted(root, Kind::Sprint, &meta, sprint(&meta, &mine, &ids))?);
    }
    Ok(out)
}

/// Write the planned documents. Ones imported before are skipped unless `force`.
pub fn write(root: &Path, planned: &[Converted], force: bool) -> Result<usize> {
    let mut n = 0;
    for c in planned.iter().filter(|c| force || !c.exists) {
        write_one(root, c)?;
        n += 1;
    }
    Ok(n)
}

/// Write one planned document, for callers that report progress file by file.
pub fn write_one(root: &Path, c: &Converted) -> Result<()> {
    let path = root.join(&c.to);
    std::fs::create_dir_all(path.parent().context("target has no folder")?)?;
    std::fs::write(&path, &c.content).with_context(|| format!("cannot write {}", c.to))
}

fn read_dir_md(root: &Path, dir: &str) -> Result<Vec<Source>> {
    let Ok(rd) = std::fs::read_dir(root.join(dir)) else {
        return Ok(vec![]);
    };
    let mut names: Vec<String> = rd.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".md")).collect();
    names.sort();
    names.iter().map(|n| Source::read(root, &format!("{dir}/{n}"))).collect()
}

fn sprint_dirs(root: &Path) -> Result<Vec<String>> {
    let Ok(rd) = std::fs::read_dir(root.join(SPRINTS_DIR)) else {
        return Ok(vec![]);
    };
    let mut dirs: Vec<String> = rd.flatten().filter(|e| e.path().join("meta.md").is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    dirs.sort();
    Ok(dirs)
}

fn acceptance(root: &Path, story: &Source) -> Result<Option<String>> {
    let dir = story.path.rsplit_once("/stories/").map(|(d, _)| d).context("a story outside stories/")?;
    let path = root.join(format!("{dir}/acceptance/AC-{}.md", story.id));
    if !path.is_file() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(&path).with_context(|| format!("cannot read {}", path.display()))?;
    Ok(Some(split_frontmatter(&raw).1.to_string()))
}

/// The plugin's ids and the conclave ids they become.
struct Ids {
    map: BTreeMap<String, (String, Kind)>,
    cfg: Config,
}

impl Ids {
    fn new(cfg: &Config, adrs: &[Source], stories: &[Source], sprints: &[String], root: &Path) -> Result<Ids> {
        let mut map = BTreeMap::new();
        let mut taken: BTreeMap<String, String> = BTreeMap::new();
        let mut add = |old: &str, kind: Kind| -> Result<()> {
            let num = number(old).with_context(|| format!("`{old}` has no number"))?;
            let new = format!("{}-{num:04}", cfg.prefix_for(kind));
            if let Some(other) = taken.insert(new.clone(), old.to_string()) {
                bail!("`{old}` and `{other}` would both become {new}");
            }
            map.insert(old.to_string(), (new, kind));
            Ok(())
        };
        adrs.iter().try_for_each(|a| add(&a.id, Kind::Adr))?;
        stories.iter().try_for_each(|s| add(&s.id, Kind::Spec))?;
        sprints.iter().try_for_each(|s| add(s, Kind::Sprint))?;
        let ids = Ids { map, cfg: cfg.clone() };
        ids.check_free(root)?;
        Ok(ids)
    }

    fn rename(&self, old: &str) -> String {
        self.map.get(old).map_or_else(|| old.to_string(), |(n, _)| n.clone())
    }

    /// Every old id in `text` renamed, matching whole ids only (`FS-001` but not `FS-0010`), and
    /// not inside a path (`conclave/product/adr/ADR-001-x.md` still names the source file).
    fn rename_all(&self, text: &str) -> String {
        let mut out = text.to_string();
        for (old, (new, _)) in self.map.iter().rev() {
            out = replace_whole(&out, old, new);
        }
        out
    }

    /// Ids already taken by a document that was not imported from the same source.
    fn check_free(&self, root: &Path) -> Result<()> {
        let idx = crate::index::Index::build(root)?;
        for d in idx.docs.values().filter(|d| d.kind.is_some()) {
            let Some(id) = &d.id else { continue };
            let Some((old, _)) = self.map.iter().find(|(_, (n, _))| n == id) else { continue };
            if d.fm("imported_from").is_none_or(|f| !f.contains(&format!("/{old}"))) {
                bail!("{id} already exists at {}: the import would give that id to {old}", d.path);
            }
        }
        Ok(())
    }

    fn converted(&self, root: &Path, kind: Kind, src: &Source, content: String) -> Result<Converted> {
        let id = self.rename(&src.id);
        let dir = self.cfg.dir_for(kind).trim_end_matches('/');
        let to = format!("{dir}/{id}-{}.md", src.slug());
        let exists = imported_before(root, dir, &id, &src.path)?;
        Ok(Converted { from: src.path.clone(), to, id, kind, exists, content })
    }
}

fn imported_before(root: &Path, dir: &str, id: &str, from: &str) -> Result<bool> {
    let Ok(rd) = std::fs::read_dir(root.join(dir)) else { return Ok(false) };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with(&format!("{id}-")) {
            let raw = std::fs::read_to_string(e.path()).with_context(|| format!("cannot read {dir}/{name}"))?;
            return Ok(doc::parse(&name, &raw).fm("imported_from") == Some(from));
        }
    }
    Ok(false)
}

fn number(id: &str) -> Option<u32> {
    id.rsplit('-').next()?.parse().ok()
}

fn replace_whole(text: &str, old: &str, new: &str) -> String {
    let id_char = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for (i, _) in text.match_indices(old) {
        let end = i + old.len();
        let before = text[..i].chars().last();
        if id_char(before) || before == Some('/') || id_char(text[end..].chars().next()) {
            continue;
        }
        out.push_str(&text[last..i]);
        out.push_str(new);
        last = end;
    }
    out.push_str(&text[last..]);
    out
}

/// The body's `## ` sections in order: heading and text, the H1 and anything before left out.
fn sections(body: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    let mut fence = false;
    for line in body.lines() {
        if line.trim_start().starts_with("```") {
            fence = !fence;
        }
        match line.strip_prefix("## ").filter(|_| !fence) {
            Some(h) => out.push((h.trim().to_string(), String::new())),
            None => {
                if let Some((_, text)) = out.last_mut() {
                    text.push_str(line);
                    text.push('\n');
                }
            }
        }
    }
    out.into_iter().map(|(h, t)| (h, t.trim().to_string())).collect()
}

/// The first section whose heading starts with one of `names` (case-insensitive).
fn take(secs: &mut Vec<(String, String)>, names: &[&str]) -> Option<String> {
    let i = secs.iter().position(|(h, _)| names.iter().any(|n| h.to_ascii_lowercase().starts_with(n)))?;
    Some(secs.remove(i).1).filter(|t| !t.is_empty())
}

fn yaml_list(items: &[String]) -> String {
    format!("[{}]", items.iter().map(|s| format!("\"{}\"", s.replace('"', "'"))).collect::<Vec<_>>().join(", "))
}

fn quoted(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "'"))
}

/// The imported status, never a final one, and the plugin's own when it differs.
fn status_lines(src: &Source, now: &str) -> String {
    let mut s = format!("status: {now}\n");
    if let Some(old) = src.text("status").filter(|o| *o != now) {
        s.push_str(&format!("imported_status: {}\n", quoted(old)));
    }
    s.push_str(&format!("imported_from: {}\n", quoted(&src.path)));
    s
}

fn adr(src: &Source, ids: &Ids, specs: Vec<String>) -> String {
    let id = ids.rename(&src.id);
    let num = id.rsplit('-').next().unwrap_or_default().to_string();
    let mut secs = sections(&ids.rename_all(&src.body));
    take(&mut secs, &["status"]);
    let date = src.text("date").map_or_else(doc::today, str::to_string);
    let mut out = format!("---\nkind: adr\nid: {id}\n{}version: 0.1.0\ndate: {}\ndeciders: {}\napplies_to: []\nsupersedes: []\nspecs: {}\n---\n# {id}: {}\n\n", status_lines(src, "proposed"), quoted(&date), yaml_list(&src.list("deciders")), yaml_list(&specs), src.title());
    let filler = |t: Option<String>, f: &str| t.unwrap_or_else(|| f.to_string());
    out.push_str(&format!("## Context\n{}\n\n", filler(take(&mut secs, &["context"]), "[?] Facts that force the decision.")));
    out.push_str(&format!("## Decision\n{}\n\n", filler(take(&mut secs, &["decision"]), "[?] Decision.")));
    out.push_str(&format!("## Rules\n{}\n\n", take(&mut secs, &["rules"]).map_or_else(|| format!("- R-{num}-1 MUST [?] The rules this decision implies."), |r| rules(&r, &num))));
    out.push_str(&format!("## Verify\n{}\n\n", filler(take(&mut secs, &["verify"]), "[?] Commands that exit 0 when the rules hold.\n\n```bash\ntrue\n```")));
    out.push_str(&format!("## Alternatives\n{}\n\n", filler(take(&mut secs, &["alternatives", "options"]), "- [?] Options considered and why they were rejected.")));
    out.push_str(&format!("## Consequences\n{}\n\n", filler(take(&mut secs, &["consequences"]), "- Good: [?]\n- Bad: [?]")));
    out.push_str(&format!("## Out of scope\n{}\n\n", filler(take(&mut secs, &["out of scope"]), "- [?]")));
    let questions = open_questions(take(&mut secs, &["grey zones", "open questions"]));
    for (h, t) in secs {
        out.push_str(&format!("## {h}\n{t}\n\n"));
    }
    out.push_str(&format!("## Open questions\n{questions}"));
    out
}

/// `- **MUST-001** text` becomes `- R-0001-1 MUST text`; other lines stay.
fn rules(text: &str, num: &str) -> String {
    let mut n = 0;
    let lines = text.lines().map(|l| {
        let Some(item) = l.strip_prefix("- **") else { return l.to_string() };
        let Some((tag, rest)) = item.split_once("**") else { return l.to_string() };
        let keyword = tag.trim_end_matches(|c: char| c.is_ascii_digit() || c == '-').replace('-', " ");
        if !["MUST", "MUST NOT", "SHOULD", "SHOULD NOT", "MAY"].contains(&keyword.as_str()) {
            return l.to_string();
        }
        n += 1;
        format!("- R-{num}-{n} {keyword} {}", rest.trim())
    });
    lines.collect::<Vec<_>>().join("\n")
}

/// The plugin's grey zone bullets as unchecked open questions.
fn open_questions(text: Option<String>) -> String {
    let Some(text) = text else { return String::new() };
    let lines = text.lines().map(|l| match l.strip_prefix("- ") {
        Some(item) if !item.starts_with('[') => format!("- [ ] {item}"),
        _ => l.to_string(),
    });
    lines.collect::<Vec<_>>().join("\n") + "\n"
}

fn spec(src: &Source, ac: Option<&String>, ids: &Ids, lang: &str) -> String {
    let id = ids.rename(&src.id);
    let mut secs = sections(&ids.rename_all(&src.body));
    let kind = if src.text("type") == Some("bug") { "bug" } else { "feature" };
    let adrs: Vec<String> = src.list("adrs").iter().map(|a| ids.rename(a)).collect();
    let date = src.text("created_at").map_or_else(doc::today, str::to_string);
    let mut fm = format!("---\nkind: spec\nid: {id}\ntype: {kind}\n{}date: {}\nadrs: {}\n", status_lines(src, "draft"), quoted(&date), yaml_list(&adrs));
    for key in ["epic", "discipline", "estimate", "priority", "assignee"] {
        if let Some(v) = src.text(key) {
            fm.push_str(&format!("{key}: {}\n", quoted(v)));
        }
    }
    let title = src.title();
    let mut out = format!("{fm}---\n# {id}: {title}\n\n");
    out.push_str(&format!("## Why\n{}\n\n", take(&mut secs, &["user story", "why"]).unwrap_or_else(|| "[?]".into())));
    take(&mut secs, &["acceptance criteria"]);
    let non_goals = take(&mut secs, &["out of scope", "non-goals"]).map_or_else(|| "- [?]".into(), |t| if t.starts_with("- ") { t } else { format!("- {t}") });
    out.push_str(&format!("## Scope\n- [?] What this spec covers.\n\n### Non-goals\n{non_goals}\n\n"));
    out.push_str("## Business rules\n1. BR-1: [?]\n\n");
    let shall = if lang == "es" { "The system SHALL meet every scenario below (Spanish text kept from the story)." } else { "The system SHALL meet every scenario below." };
    out.push_str(&format!("## Requirements\n### Requirement: {title}\n{shall}\n\n{}\n\n", scenarios(ac.map(|a| ids.rename_all(a)).as_deref())));
    out.push_str("## Tasks\n1. [?] Steps from the technical notes → verify: `[?]`\n\n");
    for (h, t) in secs.into_iter().filter(|(_, t)| !t.eq_ignore_ascii_case("none")) {
        out.push_str(&format!("## {h}\n{t}\n\n"));
    }
    out.push_str("## Open questions\n");
    out
}

/// `## Scenario N: title` with `**Given** ...` lines, as conclave scenarios.
fn scenarios(ac: Option<&str>) -> String {
    let mut out = vec![];
    for (h, text) in ac.map(sections).unwrap_or_default() {
        let Some(title) = h.split_once(':').map(|(_, t)| t.trim()).filter(|_| h.to_ascii_lowercase().starts_with("scenario")) else { continue };
        out.push(format!("#### Scenario: {title}"));
        for l in text.lines().map(str::trim).filter(|l| l.starts_with("**")) {
            let Some((word, rest)) = l.trim_start_matches("**").split_once("**") else { continue };
            out.push(format!("- **{}** {}", word.trim().to_ascii_uppercase(), rest.trim()));
        }
        out.push(String::new());
    }
    if out.is_empty() {
        return "#### Scenario: [?]\n- **GIVEN** [?]\n- **WHEN** [?]\n- **THEN** [?]".into();
    }
    out.join("\n").trim_end().to_string()
}

fn sprint(src: &Source, stories: &[&Source], ids: &Ids) -> String {
    let id = ids.rename(&src.id);
    let mut secs = sections(&ids.rename_all(&src.body));
    let start = src.text("target_start").or(src.text("created_at")).map_or_else(doc::today, str::to_string);
    let end = src.text("target_end").unwrap_or("[?]");
    let capacity = match src.fm.get("committed_units") {
        Some(serde_yaml::Value::Number(n)) => n.to_string(),
        _ => src.text("committed_units").unwrap_or("[?]").to_string(),
    };
    let mut out = format!("---\nkind: sprint\nid: {id}\n{}start: {}\nend: {}\ncapacity: {}\n---\n# {id}: {}\n\n", status_lines(src, "planned"), quoted(&start), quoted(end), quoted(&capacity), src.title());
    out.push_str(&format!("## Goal\n{}\n\n", take(&mut secs, &["goal"]).unwrap_or_else(|| "[?]".into())));
    // The plugin's own notes on its sprint lifecycle mean nothing once imported.
    take(&mut secs, &["stories"]);
    take(&mut secs, &["status transitions"]);
    out.push_str("## Specs\n| Spec | Estimate | Owner |\n|---|---|---|\n");
    for s in stories {
        out.push_str(&format!("| {} | {} | {} |\n", ids.rename(&s.id), s.text("estimate").unwrap_or("[?]"), s.text("assignee").unwrap_or("[?]")));
    }
    out.push_str(&format!("\n## Risks\n{}\n\n", take(&mut secs, &["risks"]).unwrap_or_else(|| "- [?]".into())));
    for (h, t) in secs {
        out.push_str(&format!("## {h}\n{t}\n\n"));
    }
    out.push_str("## Open questions\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lint;
    use std::path::PathBuf;

    const ADR: &str = "---\nid: \"ADR-001\"\ntitle: \"Monorepo\"\nstatus: accepted\ndate: \"2026-12-12\"\ndeciders: [\"Gio\"]\n---\n# ADR-001: Monorepo\n\n## Status\n\nAccepted\n\n## Context\n\nOne repo. See FS-001.\n\n## Decision\n\nUse pnpm.\n\n## Rules (MUST)\n\n- **MUST-001** One git root.\n- **MUST-NOT-002** No yarn.lock.\n\n## Verify\n\n```bash\ntest ! -e yarn.lock\n```\n\n## Grey zones (para el PO)\n\n- **Remote cache**: when?\n";
    const STORY: &str = "---\nid: \"FS-001\"\ntitle: \"Scaffold\"\nstatus: ready\ntype: \"enabler\"\nadrs: [\"ADR-001\"]\ndiscipline: \"devops\"\nestimate: \"M\"\nassignee: \"Gio\"\n---\n# FS-001: Scaffold\n\n## User story\n\n**In order to** build\n**We need** a monorepo per ADR-001\n\n## Out of scope\n\nFeatures.\n\n## Dependencies\n\nnone\n";
    const AC: &str = "---\nstory: \"FS-001\"\n---\n# AC-FS-001\n\n## Scenario 1: Clean clone builds\n\n**Given** a clean clone\n**When** `pnpm build` runs\n**Then** it exits 0\n";
    const META: &str = "---\nid: \"SPRINT-000\"\ntitle: \"Walking skeleton\"\nstatus: active\ncommitted_units: 15\ntarget_start: \"2026-12-12\"\ntarget_end: \"2026-12-20\"\n---\n# SPRINT-000: Walking skeleton\n\n## Goal\n\nIt builds.\n\n## Stories included\n\n- FS-001\n";

    struct Repo(PathBuf);

    impl Drop for Repo {
        fn drop(&mut self) {
            if let Err(e) = std::fs::remove_dir_all(&self.0) {
                panic!("cannot remove {}: {e}", self.0.display());
            }
        }
    }

    fn repo(name: &str) -> Repo {
        let root = std::env::temp_dir().join(format!("conclave-import-{name}-{}", std::process::id()));
        let files = [
            ("conclave/product/adr/ADR-001-monorepo.md", ADR),
            ("conclave/sprints/SPRINT-000/stories/FS-001-scaffold.md", STORY),
            ("conclave/sprints/SPRINT-000/acceptance/AC-FS-001.md", AC),
            ("conclave/sprints/SPRINT-000/meta.md", META),
        ];
        for (path, body) in files {
            std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            std::fs::write(root.join(path), body).unwrap();
        }
        Repo(root)
    }

    fn run(r: &Repo) -> Vec<Converted> {
        let planned = plan(&r.0, &Config::defaults("none", vec![])).unwrap();
        write(&r.0, &planned, false).unwrap();
        planned
    }

    fn read(r: &Repo, c: &Converted) -> String {
        std::fs::read_to_string(r.0.join(&c.to)).unwrap()
    }

    #[test]
    fn plugin_documents_become_conclave_documents_with_their_numbers() {
        let r = repo("ids");
        let planned = run(&r);
        let to: Vec<_> = planned.iter().map(|c| c.to.as_str()).collect();
        assert_eq!(to, ["docs/adr/ADR-0001-monorepo.md", "docs/specs/SPEC-0001-scaffold.md", "docs/sprints/SPRINT-0000-walking-skeleton.md"]);
        for c in &planned {
            let raw = read(&r, c);
            let report = lint::check(&doc::parse(&c.to, &raw));
            assert!(report.errors.is_empty(), "{}: {:?}\n{raw}", c.to, report.errors);
        }
        let adr = read(&r, &planned[0]);
        assert!(adr.contains("- R-0001-1 MUST One git root.") && adr.contains("- R-0001-2 MUST NOT No yarn.lock."), "{adr}");
        assert!(adr.contains("See SPEC-0001.") && adr.contains("specs: [\"SPEC-0001\"]"), "{adr}");
        assert!(adr.contains("## Open questions\n- [ ] **Remote cache**: when?"), "{adr}");
        assert!(!adr.contains("## Status"), "{adr}");
    }

    #[test]
    fn nothing_lands_in_a_final_status() {
        let r = repo("status");
        let planned = run(&r);
        let status = |c: &Converted| doc::parse(&c.to, &read(&r, c)).status.unwrap();
        assert_eq!(planned.iter().map(status).collect::<Vec<_>>(), ["proposed", "draft", "planned"]);
        assert!(read(&r, &planned[0]).contains("imported_status: \"accepted\""));
    }

    #[test]
    fn stories_bring_their_scenarios_and_sprints_their_specs() {
        let r = repo("spec");
        let planned = run(&r);
        let spec = read(&r, &planned[1]);
        assert!(spec.contains("#### Scenario: Clean clone builds\n- **GIVEN** a clean clone\n- **WHEN** `pnpm build` runs\n- **THEN** it exits 0"), "{spec}");
        assert!(spec.contains("adrs: [\"ADR-0001\"]") && spec.contains("a monorepo per ADR-0001"), "{spec}");
        assert!(spec.contains("### Non-goals\n- Features.") && !spec.contains("## Dependencies"), "{spec}");
        let sprint = read(&r, &planned[2]);
        assert!(sprint.contains("| SPEC-0001 | M | Gio |") && sprint.contains("capacity: \"15\""), "{sprint}");
    }

    #[test]
    fn a_second_import_skips_what_it_wrote_and_an_id_in_use_stops_it() {
        let r = repo("again");
        run(&r);
        let again = plan(&r.0, &Config::defaults("none", vec![])).unwrap();
        assert!(again.iter().all(|c| c.exists));
        assert_eq!(write(&r.0, &again, false).unwrap(), 0);
        std::fs::write(r.0.join("docs/specs/SPEC-0001-mine.md"), "---\nkind: spec\nid: SPEC-0001\n---\n").unwrap();
        let e = plan(&r.0, &Config::defaults("none", vec![])).unwrap_err();
        assert!(format!("{e:#}").contains("SPEC-0001 already exists"), "{e:#}");
    }

    #[test]
    fn ids_inside_paths_and_longer_ids_stay() {
        let ids = |s: &str| replace_whole(s, "FS-001", "SPEC-0001");
        assert_eq!(ids("FS-001, FS-0010 and conclave/FS-001-x.md"), "SPEC-0001, FS-0010 and conclave/FS-001-x.md");
    }
}
