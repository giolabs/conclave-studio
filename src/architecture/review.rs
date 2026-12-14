use super::{preview, spec::DiagramEdge};
use crate::config::Config;
use crate::doc::{self, Doc, Kind, set_frontmatter};
use crate::index::Index;
use crate::templates::{self, Vars};
use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

#[derive(Deserialize)]
pub struct ReviewTarget {
    pub spec: String,
    pub from: String,
    pub to: String,
    pub adr: String,
    pub rule: String,
}

impl ReviewTarget {
    /// Resolve the selection against the current repository, including the accepted rule.
    pub fn proposed_edge(&self, root: &Path) -> Result<DiagramEdge> {
        preview(root, &self.spec)?
            .proposed
            .into_iter()
            .flat_map(|diagram| diagram.edges)
            .find(|edge| {
                edge.edge.from == self.from && edge.edge.to == self.to
                    && !edge.tasks.is_empty()
                    && edge.conflicts.iter().any(|conflict| conflict.adr == self.adr && conflict.rule == self.rule)
            })
            .context("The proposed conflict changed. Refresh the architecture preview and select it again.")
    }

    pub fn references(&self, tasks: &[String]) -> String {
        format!(
            "{} · {} · {} / {}\n`{}` → `{}`",
            self.spec,
            tasks.join(", "),
            self.adr,
            self.rule,
            self.from,
            self.to
        )
    }
}

/// Open or create the proposed replacement for this SPEC, ADR and rule.
pub fn propose_revision(root: &Path, target: &ReviewTarget) -> Result<String> {
    let edge = target.proposed_edge(root)?;
    let index = Index::build(root)?;
    let original = index
        .by_id(&target.adr)
        .context("The accepted ADR was removed")?;
    ensure!(
        original.kind == Some(Kind::Adr) && original.status.as_deref() == Some("accepted"),
        "The ADR is no longer accepted"
    );
    let config = Config::load(root)?;
    let adrs = index.of_kind(Kind::Adr);
    if let Some(id) = adrs.iter().find_map(|doc| {
        (doc.status.as_deref() == Some("proposed")
            && doc.fm("supersedes") == Some(&target.adr)
            && doc.fm("specs") == Some(&target.spec)
            && doc.fm("architecture_review_rule") == Some(&target.rule))
        .then_some(doc.id.as_deref())
        .flatten()
    }) {
        return Ok(id.to_owned());
    }

    let folder = revision_folder(root, Path::new(config.dir_for(Kind::Adr)))?;
    let (id, num) = next_revision_id(config.prefix_for(Kind::Adr), &adrs)?;
    let (title, context) = if config.lang == "es" {
        (
            format!("Revisar {} ({})", target.adr, target.rule),
            "Revisar la regla a partir de la dependencia propuesta. Documentar la decisión y las reglas que seguirán vigentes.",
        )
    } else {
        (
            format!("Review {} ({})", target.adr, target.rule),
            "Review the rule against the proposed dependency. Document the decision and the rules that will remain in force.",
        )
    };
    let vars = Vars {
        id: &id,
        num: &num,
        title: &title,
        date: &doc::today(),
        spec_type: "",
    };
    let body = revision_markdown(
        target,
        original,
        &config.lang,
        &vars,
        context,
        &target.references(&edge.tasks),
    )?;
    let path = folder.join(format!("{id}-{}.md", templates::slugify(&title)));
    let mut file = tempfile::NamedTempFile::new_in(&folder)?;
    file.write_all(body.as_bytes())?;
    file.persist_noclobber(&path)
        .with_context(|| format!("Cannot create {}", path.display()))?;
    Ok(id)
}

fn revision_folder(root: &Path, dir: &Path) -> Result<PathBuf> {
    let root = root.canonicalize()?;
    ensure!(
        dir.components()
            .all(|part| matches!(part, Component::Normal(_) | Component::CurDir)),
        "ADR folder must be inside the repository"
    );
    let mut folder = root.clone();
    for part in dir.components() {
        folder.push(part);
        fs::create_dir_all(&folder)?;
        folder = folder.canonicalize()?;
        ensure!(
            folder.starts_with(&root) && folder.is_dir(),
            "ADR folder must be inside the repository"
        );
    }

    Ok(folder)
}

fn next_revision_id(prefix: &str, adrs: &[&Doc]) -> Result<(String, String)> {
    ensure!(
        !prefix.is_empty()
            && prefix
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'),
        "Invalid ADR prefix"
    );
    let id_start = format!("{prefix}-");
    let greatest = adrs
        .iter()
        .filter_map(|doc| {
            doc.id
                .as_deref()?
                .strip_prefix(&id_start)?
                .parse::<u32>()
                .ok()
        })
        .max()
        .unwrap_or_default();
    let number = greatest
        .checked_add(1)
        .context("No ADR numbers available")?;
    let num = format!("{number:04}");
    let id = format!("{id_start}{num}");
    Ok((id, num))
}

fn revision_markdown(
    target: &ReviewTarget,
    original: &Doc,
    lang: &str,
    vars: &Vars<'_>,
    context: &str,
    references: &str,
) -> Result<String> {
    let mut body = templates::render(Kind::Adr, lang, vars);
    let scopes: Vec<_> = original
        .fm("applies_to")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|scope| !scope.is_empty())
        .collect();
    body = set_frontmatter(&body, "applies_to", &serde_json::to_string(&scopes)?);
    body = set_frontmatter(&body, "supersedes", &serde_json::to_string(&[&target.adr])?);
    body = set_frontmatter(&body, "specs", &serde_json::to_string(&[&target.spec])?);
    body = set_frontmatter(
        &body,
        "architecture_review_rule",
        &serde_json::to_string(&target.rule)?,
    );
    let body = body.replacen(
        "## Context\n",
        &format!("## Context\n{context}\n\n{references}\n\n"),
        1,
    );
    Ok(body.replace("```bash\ntrue\n```", "[?]"))
}
