use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};
use std::path::{Component, Path, PathBuf};
use tree_sitter::{Node, Parser};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Layer {
    Presentation,
    Application,
    Domain,
    Infrastructure,
}

impl Layer {
    pub const ALL: [Self; 4] = [
        Self::Presentation,
        Self::Application,
        Self::Domain,
        Self::Infrastructure,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Presentation => "Presentation",
            Self::Application => "Application",
            Self::Domain => "Domain",
            Self::Infrastructure => "Infrastructure",
        }
    }

    pub fn from_path(path: &str) -> Option<Self> {
        let mut parts = path.split('/');
        if parts.next() != Some("src") {
            return None;
        }
        parts.next()?;
        let layer = parts.next()?;
        parts.next()?;
        Self::ALL
            .into_iter()
            .find(|item| item.name().eq_ignore_ascii_case(layer))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FileNode {
    pub path: String,
    pub layer: Option<Layer>,
}

impl FileNode {
    pub fn new(path: String) -> Self {
        Self {
            layer: Layer::from_path(&path),
            path,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Edge {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UnresolvedImport {
    pub file: String,
    pub import: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportExample {
    pub layer: Layer,
    pub file: String,
    pub target: String,
    pub reference: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Model {
    pub files: Vec<FileNode>,
    pub edges: Vec<Edge>,
    pub unresolved: Vec<UnresolvedImport>,
    pub parse_errors: Vec<String>,
    #[serde(skip)]
    pub(super) import_examples: Vec<ImportExample>,
}

pub(super) fn nest_dependency(root: &Path) -> Result<Option<&'static str>> {
    let Some(package) = super::read_optional(&root.join("package.json"))? else {
        return Ok(None);
    };
    let Ok(package) = serde_json::from_str::<serde_json::Value>(&package) else {
        return Ok(None);
    };
    Ok(["dependencies", "devDependencies"]
        .into_iter()
        .find(|field| package[*field]["@nestjs/core"].is_string()))
}

fn supported(root: &Path) -> Result<bool> {
    let nest_config = super::read_optional(&root.join("nest-cli.json"))?;
    let monorepo = nest_config
        .as_deref()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(text).ok())
        .is_some_and(|value| {
            value["monorepo"].as_bool() == Some(true)
                || value["projects"]
                    .as_object()
                    .is_some_and(|projects| !projects.is_empty())
        });
    Ok(nest_dependency(root)?.is_some() && !monorepo && root.join("src").is_dir())
}

pub fn analyze(root: &Path) -> Result<Option<Model>> {
    if !supported(root)? {
        return Ok(None);
    }
    anyhow::ensure!(
        root.join("src")
            .canonicalize()?
            .starts_with(root.canonicalize()?),
        "src points outside the repository"
    );
    let mut files = Vec::new();
    for entry in ignore::WalkBuilder::new(root.join("src"))
        .filter_entry(|entry| entry.file_name() != "node_modules")
        .build()
    {
        let entry = entry?;
        if entry.file_type().is_some_and(|kind| kind.is_file())
            && entry.path().extension().is_some_and(|ext| ext == "ts")
        {
            files.push(
                entry
                    .path()
                    .strip_prefix(root)?
                    .to_string_lossy()
                    .replace(std::path::MAIN_SEPARATOR, "/"),
            );
        }
    }
    files.sort();
    if !files.iter().any(|path| Layer::from_path(path).is_some()) {
        return Ok(None);
    }
    let paths = files.iter().map(String::as_str).collect();
    let mut parser = Parser::new();
    parser.set_language(&tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into())?;
    let mut model = Model::default();
    let mut edges = BTreeSet::new();
    for file in &files {
        let text =
            std::fs::read_to_string(root.join(file)).with_context(|| format!("read {file}"))?;
        let tree = parser
            .parse(&text, None)
            .with_context(|| format!("parse {file}"))?;
        if tree.root_node().has_error() {
            model.parse_errors.push(file.clone());
        }
        let layer = Layer::from_path(file);
        let mut cursor = tree.root_node().walk();
        for statement in tree.root_node().named_children(&mut cursor) {
            let Some(import) = static_source(statement, &text) else {
                continue;
            };
            if !import.starts_with("./") && !import.starts_with("../") {
                continue;
            }
            if let Some(target) = resolve(file, import, &paths) {
                if let Some(layer) = layer
                    && Layer::from_path(&target) != Some(layer)
                    && !model
                        .import_examples
                        .iter()
                        .any(|example| example.layer == layer)
                {
                    model.import_examples.push(ImportExample {
                        layer,
                        file: file.clone(),
                        target: target.clone(),
                        reference: import.into(),
                    });
                }
                edges.insert(Edge {
                    from: file.clone(),
                    to: target,
                });
            } else {
                model.unresolved.push(UnresolvedImport {
                    file: file.clone(),
                    import: import.into(),
                });
            }
        }
    }
    model.files = files.into_iter().map(FileNode::new).collect();
    model.edges = edges.into_iter().collect();
    Ok(Some(model))
}

fn static_source<'a>(statement: Node<'_>, text: &'a str) -> Option<&'a str> {
    if !matches!(statement.kind(), "import_statement" | "export_statement") {
        return None;
    }
    let source = statement.child_by_field_name("source")?;
    let quoted = text.get(source.byte_range())?;
    quoted.get(1..quoted.len().checked_sub(1)?)
}

fn resolve(from: &str, reference: &str, paths: &HashSet<&str>) -> Option<String> {
    let path = Path::new(from).parent()?.join(reference);
    let mut normalized = PathBuf::new();
    for part in path.components() {
        match part {
            Component::Normal(p) => normalized.push(p),
            Component::CurDir => {}
            Component::ParentDir if normalized.pop() => {}
            _ => return None,
        }
    }
    let target = normalized.to_str()?.replace(std::path::MAIN_SEPARATOR, "/");
    let mut candidates = vec![target.clone()];
    if let Some(js) = target.strip_suffix(".js") {
        candidates.push(format!("{js}.ts"));
    }
    candidates.push(format!("{target}.ts"));
    candidates.push(format!("{target}/index.ts"));
    candidates
        .into_iter()
        .find(|path| paths.contains(path.as_str()))
}
