use super::markdown::{sections, yaml_section};
use super::model::{Edge, FileNode, Model};
use super::rules::{Conflict, Rule, conflicts};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Declaration {
    version: u32,
    tasks: BTreeMap<String, TaskChange>,
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct TaskChange {
    add: Vec<String>,
    change: Vec<String>,
    add_dependencies: Vec<Edge>,
    scenarios: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Task {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Serialize)]
pub struct Scenario {
    pub title: String,
    pub body: String,
    pub tasks: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Current,
    Added,
    Modified,
}

#[derive(Debug, Serialize)]
pub struct DiagramFile {
    #[serde(flatten)]
    pub file: FileNode,
    pub change: Change,
    pub tasks: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct DiagramEdge {
    #[serde(flatten)]
    pub edge: Edge,
    pub tasks: Vec<String>,
    pub conflicts: Vec<Conflict>,
}

#[derive(Debug, Serialize)]
pub struct Diagram {
    pub files: Vec<DiagramFile>,
    pub edges: Vec<DiagramEdge>,
    pub mermaid: String,
}

pub fn tasks(body: &str) -> Vec<(usize, String)> {
    tasks_with_verification(body).into_iter().map(|(number, title, _)| (number, title)).collect()
}

pub fn tasks_with_verification(body: &str) -> Vec<(usize, String, Option<String>)> {
    sections(body, "## ")
        .into_iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("Tasks"))
        .flat_map(|(_, body)| {
            body.lines()
                .filter_map(|line| {
                    let (number, title) = line.trim().split_once(". ")?;
                    let (title, verify) = title.split_once(" → verify").map_or((title, None), |(title, suffix)| {
                        let command = suffix.trim_start().strip_prefix(':').map(str::trim)
                            .filter(|value| !value.is_empty() && !value.contains("[?]"))
                            .map(|value| value.strip_prefix('`').and_then(|value| value.strip_suffix('`')).unwrap_or(value).to_owned());
                        (title, command)
                    });
                    Some((number.parse().ok()?, title.trim().to_owned(), verify))
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

pub fn scenarios(body: &str) -> Vec<Scenario> {
    sections(body, "## ")
        .iter()
        .filter(|(name, _)| name.eq_ignore_ascii_case("Requirements"))
        .flat_map(|(_, body)| sections(body, "#### Scenario: "))
        .map(|(title, body)| Scenario {
            title,
            body: body.trim().into(),
            tasks: Vec::new(),
        })
        .collect()
}

pub fn diagram(model: &Model, rules: &[Rule]) -> Diagram {
    let files = model
        .files
        .iter()
        .map(|file| DiagramFile {
            file: file.clone(),
            change: Change::Current,
            tasks: vec![],
        })
        .collect();
    let edges = model
        .edges
        .iter()
        .map(|edge| DiagramEdge {
            edge: edge.clone(),
            tasks: vec![],
            conflicts: conflicts(edge, rules),
        })
        .collect();
    let mut diagram = Diagram {
        files,
        edges,
        mermaid: String::new(),
    };
    diagram.mermaid = super::mermaid::render(&diagram);
    diagram
}

fn validate_path(path: &str) -> Result<()> {
    ensure!(
        path.starts_with("src/")
            && path.ends_with(".ts")
            && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
            && !path.contains(['\\', '\0']),
        "Invalid architecture path {path}: use a repository-relative TypeScript path under src/"
    );
    Ok(())
}

struct Changes {
    files: BTreeMap<String, (Change, BTreeSet<String>)>,
    edges: BTreeMap<Edge, BTreeSet<String>>,
    scenarios: BTreeMap<String, BTreeSet<String>>,
}

fn record_file(
    changes: &mut BTreeMap<String, (Change, BTreeSet<String>)>,
    root: &Path,
    current: &BTreeSet<&str>,
    path: String,
    change: Change,
    task: &str,
) -> Result<()> {
    validate_path(&path)?;
    match change {
        Change::Added => ensure!(
            !current.contains(path.as_str()) && !root.join(&path).exists(),
            "{task}: {path} already exists"
        ),
        Change::Modified => ensure!(
            current.contains(path.as_str()),
            "{task}: cannot find modified file {path}"
        ),
        Change::Current => unreachable!("only declarations are recorded"),
    }
    let entry = changes
        .entry(path)
        .or_insert_with(|| (change, BTreeSet::new()));
    ensure!(
        entry.0 == change,
        "{task}: conflicting declarations for a file"
    );
    entry.1.insert(task.to_owned());
    Ok(())
}

#[derive(Debug)]
pub(super) struct UnknownTask(pub String);

impl std::fmt::Display for UnknownTask {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Unknown task {} in Architecture changes", self.0)
    }
}

impl std::error::Error for UnknownTask {}

fn collect(
    root: &Path,
    model: &Model,
    entries: BTreeMap<String, TaskChange>,
    tasks: &[Task],
    scenarios: &[Scenario],
) -> Result<Changes> {
    let current = model.files.iter().map(|file| file.path.as_str()).collect();
    let mut changes = Changes {
        files: BTreeMap::new(),
        edges: BTreeMap::new(),
        scenarios: BTreeMap::new(),
    };
    for (task, change) in entries {
        ensure!(
            tasks.iter().any(|known| known.id == task),
            UnknownTask(task.clone())
        );
        for path in change.add {
            record_file(
                &mut changes.files,
                root,
                &current,
                path,
                Change::Added,
                &task,
            )?;
        }
        for path in change.change {
            record_file(
                &mut changes.files,
                root,
                &current,
                path,
                Change::Modified,
                &task,
            )?;
        }
        for edge in change.add_dependencies {
            changes.edges.entry(edge).or_default().insert(task.clone());
        }
        for scenario in change.scenarios {
            ensure!(
                scenarios.iter().any(|known| known.title == scenario),
                "{task}: unknown scenario {scenario}"
            );
            changes
                .scenarios
                .entry(scenario)
                .or_default()
                .insert(task.clone());
        }
    }
    for edge in changes.edges.keys() {
        for path in [&edge.from, &edge.to] {
            validate_path(path)?;
            ensure!(
                current.contains(path.as_str()) || changes.files.contains_key(path),
                "Unresolved dependency path {path}"
            );
        }
        ensure!(
            !model.edges.contains(edge),
            "Dependency already exists: {} → {}",
            edge.from,
            edge.to
        );
    }
    Ok(changes)
}

pub fn proposed(
    root: &Path,
    text: &str,
    model: &Model,
    rules: &[Rule],
    tasks: &[Task],
    scenarios: &mut [Scenario],
) -> Result<Option<Diagram>> {
    let Some(declaration) = yaml_section::<Declaration>(text, "Architecture changes")? else {
        return Ok(None);
    };
    ensure!(
        declaration.version == 1,
        "Unsupported Architecture changes version {}",
        declaration.version
    );
    let mut changes = collect(root, model, declaration.tasks, tasks, scenarios)?;
    let mut proposed = diagram(model, rules);
    for node in &mut proposed.files {
        if let Some((change, tasks)) = changes.files.remove(&node.file.path) {
            node.change = change;
            node.tasks = tasks.into_iter().collect();
        }
    }
    proposed.files.extend(
        changes
            .files
            .into_iter()
            .map(|(path, (change, tasks))| DiagramFile {
                file: FileNode::new(path),
                change,
                tasks: tasks.into_iter().collect(),
            }),
    );
    proposed
        .edges
        .extend(changes.edges.into_iter().map(|(edge, tasks)| DiagramEdge {
            conflicts: conflicts(&edge, rules),
            edge,
            tasks: tasks.into_iter().collect(),
        }));
    for scenario in scenarios {
        if let Some(tasks) = changes.scenarios.get(&scenario.title) {
            scenario.tasks = tasks.iter().cloned().collect();
        }
    }
    proposed.mermaid = super::mermaid::render(&proposed);
    Ok(Some(proposed))
}
