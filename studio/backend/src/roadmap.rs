//! Product plan from the Markdown files Discovery leaves in the repository.

use anyhow::{Context, Result, ensure};
use conclave::doc::{split_frontmatter, strip_comments};
use conclave::docmap::PRODUCT_DIR;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Serialize)]
pub struct ProductPlan {
    pub path: String,
    pub method: String,
    pub epics: Vec<Epic>,
    pub sprints: Vec<PlannedSprint>,
    pub after_launch: String,
}

#[derive(Debug, Serialize)]
pub struct Epic {
    pub id: String,
    pub title: String,
    pub body: String,
}

#[derive(Debug, Serialize)]
pub struct PlannedSprint {
    pub number: u32,
    pub theme: String,
    pub epics: Vec<String>,
}

pub fn read(root: &Path) -> Result<Option<ProductPlan>> {
    let root = root.canonicalize()?;
    let path = format!("{PRODUCT_DIR}/scrum.md");
    let Some(markdown) = read_local_markdown(&root, &path)? else {
        return Ok(None);
    };
    let manifesto = read_local_markdown(&root, &format!("{PRODUCT_DIR}/mvp-manifesto.md"))?;
    Ok(Some(parse(
        path,
        &markdown,
        manifesto.as_deref().unwrap_or_default(),
    )))
}

fn read_local_markdown(root: &Path, path: &str) -> Result<Option<String>> {
    let file = match root.join(path).canonicalize() {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error).with_context(|| format!("locate {path}")),
    };
    ensure!(
        file.starts_with(root),
        "{path} points outside the repository"
    );
    std::fs::read_to_string(file)
        .map(Some)
        .with_context(|| format!("read {path}"))
}

/// Read sections at one heading level, preserving nested headings and the original body.
fn sections<'a>(markdown: &'a str, prefix: &str) -> Vec<(&'a str, &'a str)> {
    let mut offset = 0;
    let mut active: Option<(&str, usize)> = None;
    let mut fence: Option<(char, usize)> = None;
    let mut result = Vec::new();
    for raw in markdown.split_inclusive('\n') {
        let line = raw.trim_end();
        if let Some(marker @ ('`' | '~')) = line.trim_start().chars().next() {
            let size = line
                .trim_start()
                .chars()
                .take_while(|ch| *ch == marker)
                .count();
            if size >= 3 {
                match fence {
                    Some((open, length))
                        if open == marker
                            && size >= length
                            && line.trim_start()[size..].trim().is_empty() =>
                    {
                        fence = None
                    }
                    None => fence = Some((marker, size)),
                    _ => {}
                }
                offset += raw.len();
                continue;
            }
        }
        if fence.is_none()
            && let Some(title) = line.strip_prefix(prefix)
        {
            if let Some((previous, start)) = active.replace((title.trim(), offset + raw.len())) {
                result.push((previous, markdown[start..offset].trim()));
            }
        }
        offset += raw.len();
    }
    if let Some((title, start)) = active {
        result.push((title, markdown[start..].trim()));
    }
    result
}

fn body_for<'a>(items: &[(&'a str, &'a str)], names: &[&str]) -> &'a str {
    items
        .iter()
        .find(|(title, _)| names.contains(&title.to_lowercase().as_str()))
        .map_or("", |(_, body)| body)
}

pub(crate) fn sprint_goal(markdown: &str) -> Option<String> {
    let goal = body_for(&sections(markdown, "## "), &["goal", "objetivo"]);
    if goal.is_empty() || goal == "[?]" {
        None
    } else {
        Some(goal.to_owned())
    }
}

fn epic_number(id: &str) -> Option<u32> {
    id.strip_prefix("EP-")?.parse().ok()
}

fn subject(value: &str) -> &str {
    value
        .trim_start_matches([' ', '·', '—', '–', '-', ':', '.'])
        .trim_end()
}

fn parse(path: String, roadmap: &str, manifesto: &str) -> ProductPlan {
    let plan = strip_comments(split_frontmatter(roadmap).1);
    let product = strip_comments(split_frontmatter(manifesto).1);
    let chapters = sections(&plan, "## ");
    let mut epics = BTreeMap::new();
    for (heading, body) in sections(body_for(&chapters, &["epics", "épicas"]), "### ") {
        let boundary = heading
            .find(|ch: char| !(ch.is_ascii_alphanumeric() || ch == '-'))
            .unwrap_or(heading.len());
        let (id, rest) = heading.split_at(boundary);
        if let Some(number) = epic_number(id) {
            epics.entry(number).or_insert_with(|| Epic {
                id: id.into(),
                title: subject(rest).into(),
                body: body.into(),
            });
        }
    }
    let mut sprints = BTreeMap::new();
    for (heading, body) in sections(body_for(&chapters, &["sprints"]), "### ") {
        let Some(rest) = heading.strip_prefix("Sprint ") else {
            continue;
        };
        let size = rest.bytes().take_while(u8::is_ascii_digit).count();
        let Ok(number) = rest[..size].parse() else {
            continue;
        };
        let mut ids = Vec::new();
        for line in body.lines() {
            let line = line.trim().trim_start_matches("- ").replace("**", "");
            let Some((key, value)) = line.split_once(':') else {
                continue;
            };
            if !["epics", "épicas"].contains(&key.trim().to_lowercase().as_str()) {
                continue;
            }
            for id in value.split(|ch: char| !(ch.is_ascii_alphanumeric() || ch == '-')) {
                if epic_number(id).is_some() && !ids.iter().any(|saved| saved == id) {
                    ids.push(id.to_owned());
                }
            }
        }
        sprints.entry(number).or_insert_with(|| PlannedSprint {
            number,
            theme: subject(&rest[size..]).into(),
            epics: ids,
        });
    }
    ProductPlan {
        path,
        method: body_for(&chapters, &["method", "método"]).into(),
        epics: epics.into_values().collect(),
        sprints: sprints.into_values().collect(),
        after_launch: body_for(
            &sections(&product, "## "),
            &["growth after launch", "crecimiento después del lanzamiento"],
        )
        .into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_plan_in_numeric_order_and_preserves_explicit_epic_links() {
        let plan = parse(
            "docs/product/scrum.md".into(),
            "# Plan\n\n## Method\nOne week.\n\n## Epics\n### EP-10: Audit\nKeep a log.\n### EP-2 · Requests\nSubmit a refund.\n\n## Sprints\n### Sprint 10 — Audit\nEpics: EP-10\n### Sprint 2 · Intake\n**Epics**: EP-2, EP-4, EP-2.\n",
            "# MVP\n## Growth after launch\n- Execute refunds automatically.\n## Metrics from day 1\nTime to review.",
        );
        assert_eq!(
            plan.epics
                .iter()
                .map(|epic| epic.id.as_str())
                .collect::<Vec<_>>(),
            ["EP-2", "EP-10"]
        );
        assert_eq!(plan.epics[0].body, "Submit a refund.");
        assert_eq!(plan.sprints[0].number, 2);
        assert_eq!(plan.sprints[0].theme, "Intake");
        assert_eq!(plan.sprints[0].epics, ["EP-2", "EP-4"]);
        assert_eq!(plan.method, "One week.");
        assert_eq!(plan.after_launch, "- Execute refunds automatically.");
    }

    #[test]
    fn ignores_heading_examples_and_reads_localized_sections() {
        let plan = parse(
            "plan".into(),
            "## Método\nUna semana.\n## Épicas\n```markdown\n### EP-8 · Example\n## Sprints\n```\n### EP-1 – Alta\n- Registrar la solicitud.\n## Sprints\n### Sprint 1 · Alta\n- Épicas: `EP-1`\n",
            "## Crecimiento después del lanzamiento\nAutomatización.",
        );
        assert_eq!(plan.epics.len(), 1);
        assert_eq!(plan.sprints[0].epics, ["EP-1"]);
        assert_eq!(plan.after_launch, "Automatización.");
    }
}
