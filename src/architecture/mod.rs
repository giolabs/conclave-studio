//! Local architecture model shared by the CLI, ADR verification and Studio.
mod markdown;
mod mermaid;
mod model;
pub mod review;
mod rules;
mod spec;

pub use model::{Edge, FileNode, Layer, Model, analyze};
pub use rules::Violation;
pub use spec::{tasks, tasks_with_verification};

use crate::doc::{Kind, split_frontmatter};
use crate::index::Index;
use anyhow::{Context, Result, ensure};
use serde::Serialize;
use spec::{Diagram, Scenario, Task};
use std::path::Path;

#[derive(Serialize)]
pub struct RepositoryAnalysis {
    nest_dependency: Option<&'static str>,
    typescript_config: bool,
    typescript_strict: bool,
    nest_config: bool,
    imports: Vec<model::ImportExample>,
    rules: Vec<rules::Conflict>,
}

#[derive(Serialize)]
pub struct Preview {
    pub current: Option<Diagram>,
    pub branch: Option<String>,
    pub analysis: Option<RepositoryAnalysis>,
    pub proposed: Option<Diagram>,
    pub declaration_error: Option<String>,
    pub declaration_task: Option<String>,
    pub declaration_source: Option<String>,
    pub diagnostics: Vec<String>,
    pub unresolved: Vec<model::UnresolvedImport>,
    pub tasks: Vec<Task>,
    pub scenarios: Vec<Scenario>,
}

pub fn preview(root: &Path, id: &str) -> Result<Preview> {
    let index = Index::build(root)?;
    let doc = index
        .by_id(id)
        .with_context(|| format!("Cannot find {id}"))?;
    ensure!(doc.kind == Some(Kind::Spec), "{id} is not a SPEC");
    let mut result = Preview {
        current: None,
        branch: None,
        analysis: None,
        proposed: None,
        declaration_error: None,
        declaration_task: None,
        declaration_source: None,
        diagnostics: vec![],
        unresolved: vec![],
        tasks: tasks(&doc.text)
            .into_iter()
            .map(|(number, title)| Task {
                id: format!("T{number}"),
                title,
            })
            .collect(),
        scenarios: spec::scenarios(&doc.text),
    };
    let Some(model) = analyze(root)? else {
        return Ok(result);
    };
    let mut policies = Vec::new();
    let mut adrs = index.of_kind(Kind::Adr);
    adrs.sort_by(|a, b| a.id.cmp(&b.id));
    for adr in adrs
        .into_iter()
        .filter(|adr| adr.status.as_deref() == Some("accepted"))
    {
        match rules::read(adr) {
            Ok(entries) => policies.extend(entries),
            Err(error) => result.diagnostics.push(format!(
                "{}: {error:#}",
                adr.id.as_deref().unwrap_or(&adr.path)
            )),
        }
    }
    result.current = Some(spec::diagram(&model, &policies));
    let tsconfig = match read_optional(&root.join("tsconfig.json")) {
        Ok(config) => config,
        Err(error) => {
            result.diagnostics.push(format!("tsconfig.json: {error:#}"));
            None
        }
    };
    let typescript_strict = tsconfig
        .as_deref()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(text).ok())
        .is_some_and(|config| config["compilerOptions"]["strict"].as_bool() == Some(true));
    let nest_config = read_optional(&root.join("nest-cli.json"))?
        .as_deref()
        .is_some_and(|text| serde_json::from_str::<serde_json::Value>(text).is_ok());
    result.analysis = Some(RepositoryAnalysis {
        nest_dependency: model::nest_dependency(root)?,
        typescript_config: tsconfig.is_some(),
        typescript_strict,
        nest_config,
        imports: model.import_examples.clone(),
        rules: policies.iter().map(rules::Rule::summary).collect(),
    });
    match spec::proposed(
        root,
        &doc.text,
        &model,
        &policies,
        &result.tasks,
        &mut result.scenarios,
    ) {
        Ok(proposed) => result.proposed = proposed,
        Err(error) => {
            result.declaration_error = Some(format!("{error:#}"));
            result.declaration_task = error
                .downcast_ref::<spec::UnknownTask>()
                .map(|task| task.0.clone());
            result.declaration_source = markdown::sections(&doc.text, "## ")
                .into_iter()
                .find(|(heading, _)| heading.eq_ignore_ascii_case("Architecture changes"))
                .map(|(_, body)| body);
        }
    }
    result.diagnostics.extend(
        model
            .parse_errors
            .into_iter()
            .map(|file| format!("TypeScript parse errors in {file}")),
    );
    result.unresolved = model.unresolved;
    Ok(result)
}

/// The native command shown in Verify for an ADR with an architecture policy.
pub fn verify_command(adr: &crate::doc::Doc) -> Option<String> {
    if adr.kind != Some(Kind::Adr)
        || !adr
            .headings
            .iter()
            .any(|heading| heading.eq_ignore_ascii_case("Architecture rules"))
    {
        return None;
    }
    adr.id
        .as_ref()
        .map(|id| format!("conclave arch --check {id}"))
}

pub fn check_adr(root: &Path, adr: &crate::doc::Doc) -> Result<Option<Vec<Violation>>> {
    let rules = rules::read(adr)?;
    if rules.is_empty() {
        return Ok(None);
    }
    let model = analyze(root)?.context(
        "Architecture rules require a layered NestJS application under src/<feature>/<layer>/",
    )?;
    ensure!(
        model.parse_errors.is_empty(),
        "Architecture analysis contains TypeScript parse errors"
    );
    ensure!(
        model.unresolved.is_empty(),
        "Architecture analysis contains unresolved relative imports"
    );
    Ok(Some(rules::violations(&model, &rules)))
}

pub fn export_model(root: &Path, model: &Model) -> Result<String> {
    let root = root.canonicalize()?;
    let dir = root.join(".conclave");
    std::fs::create_dir_all(&dir)?;
    ensure!(
        dir.canonicalize()?.starts_with(&root),
        ".conclave points outside the repository"
    );
    markdown::persist(
        &dir.join("architecture.json"),
        &serde_json::to_vec_pretty(model)?,
    )?;
    Ok(spec::diagram(model, &[]).mermaid)
}

const START: &str = "<!-- conclave:architecture-preview:start -->";
const END: &str = "<!-- conclave:architecture-preview:end -->";

pub fn attach(root: &Path, id: &str) -> Result<()> {
    let index = Index::build(root)?;
    let doc = index
        .by_id(id)
        .with_context(|| format!("Cannot find {id}"))?;
    ensure!(doc.kind == Some(Kind::Spec), "{id} is not a SPEC");
    let root = root.canonicalize()?;
    let path = root.join(&doc.path).canonicalize()?;
    ensure!(
        path.starts_with(&root),
        "SPEC points outside the repository"
    );
    let source = std::fs::read_to_string(&path)?;
    let snapshot = preview(&root, id)?;
    let current = snapshot
        .current
        .context("Architecture analysis is unavailable")?;
    let proposed = snapshot.proposed.with_context(|| {
        snapshot
            .declaration_error
            .unwrap_or_else(|| "No architecture changes declared".into())
    })?;
    let diagrams = format!(
        "{START}\n## Architecture preview\n\n### Current\n\n```mermaid\n{}```\n\n### Proposed\n\n```mermaid\n{}```\n{END}",
        current.mermaid, proposed.mermaid
    );
    let (_, body) = split_frontmatter(&source);
    let offset = source.len() - body.len();
    let output = match (body.find(START), body.find(END)) {
        (None, None) => format!("{}\n\n{diagrams}\n", source.trim_end()),
        (Some(start), Some(end))
            if start < end
                && body.matches(START).count() == 1
                && body.matches(END).count() == 1 =>
        {
            format!(
                "{}{diagrams}{}",
                &source[..offset + start],
                &source[offset + end + END.len()..]
            )
        }
        _ => anyhow::bail!("Invalid architecture preview markers in {id}"),
    };
    ensure!(
        std::fs::read_to_string(&path)? == source,
        "{id} changed during the preview; reopen it and retry"
    );
    if output != source {
        markdown::persist(&path, output.as_bytes())?;
    }
    Ok(())
}

fn read_optional(path: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error).with_context(|| format!("read {}", path.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc;
    use std::fs;
    use tempfile::TempDir;

    const ADR: &str = "---\nkind: adr\nid: ADR-0001\nstatus: accepted\napplies_to: ['src/orders/**']\n---\n# ADR-0001: Order boundaries\n\n## Rules\n- R-0001-1 Application must not depend on infrastructure.\n\n## Architecture rules\n```yaml\nversion: 1\nrules:\n  - id: R-0001-1\n    from: application\n    deny: [infrastructure]\n```\n";

    const SPEC: &str = "---\nkind: spec\nid: SPEC-0001\nstatus: draft\n---\n# SPEC-0001: Create an order\n\n## Requirements\n### Requirement: Accept an order\n#### Scenario: Place an order\n- **GIVEN** a basket\n- **WHEN** it is submitted\n- **THEN** it is stored\n\n## Tasks\n1. Add the adapter.\n2. Wire storage.\n\n## Architecture changes\n```yaml\nversion: 1\ntasks:\n  T1:\n    add: [src/orders/infrastructure/store.ts]\n  T2:\n    scenarios: [Place an order]\n    change: [src/orders/application/place-order.ts]\n    add_dependencies:\n      - from: src/orders/application/place-order.ts\n        to: src/orders/infrastructure/store.ts\n```\n";

    fn write(root: &Path, path: &str, content: &str) {
        let path = root.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn fixture() -> TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        write(
            root,
            "package.json",
            r#"{"dependencies":{"@nestjs/core":"*"} }"#,
        );
        write(
            root,
            "src/orders/presentation/controller.ts",
            "import { placeOrder } from '../application/place-order.js';\nimport('../infrastructure/ignored');\n// import '../not-a-dependency';",
        );
        write(
            root,
            "src/orders/application/place-order.ts",
            "export { Order } from '../domain';\nexport function placeOrder() {}",
        );
        write(root, "src/orders/domain/index.ts", "export class Order {}");
        write(
            root,
            "src/orders/shared.ts",
            "export const currency = 'USD';",
        );
        write(root, "docs/specs/SPEC-0001-order.md", SPEC);
        write(root, "docs/adr/ADR-0001-order.md", ADR);
        dir
    }

    #[test]
    fn reads_relative_imports_and_reexports_with_unsupported_and_incomplete_states() {
        let dir = fixture();
        let root = dir.path();
        let model = analyze(root).unwrap().unwrap();
        assert_eq!(model.edges.len(), 2);
        assert_eq!(model.unresolved.len(), 0);
        assert!(
            model
                .files
                .iter()
                .any(|file| file.path == "src/orders/shared.ts" && file.layer.is_none())
        );
        write(
            root,
            "src/orders/presentation/other.ts",
            "import '../application/missing';",
        );
        assert_eq!(
            analyze(root).unwrap().unwrap().unresolved[0].import,
            "../application/missing"
        );
        write(root, "nest-cli.json", r#"{"monorepo":true}"#);
        assert!(analyze(root).unwrap().is_none());
    }

    #[test]
    fn preview_check_and_attachment_use_the_same_rule() {
        let dir = fixture();
        let root = dir.path();
        let result = preview(root, "SPEC-0001").unwrap();
        assert_eq!(result.scenarios[0].tasks, ["T2"]);
        let analysis = result.analysis.as_ref().unwrap();
        assert_eq!(analysis.nest_dependency, Some("dependencies"));
        assert_eq!(analysis.rules[0].rule, "R-0001-1");
        assert!(!analysis.imports.is_empty());
        assert_eq!(result.current.unwrap().edges.len(), 2);
        let graph = result.proposed.unwrap();
        let edge = graph
            .edges
            .iter()
            .find(|edge| !edge.conflicts.is_empty())
            .unwrap();
        assert_eq!(edge.tasks, ["T2"]);
        assert_eq!(edge.conflicts[0].rule, "R-0001-1");
        assert!(graph.mermaid.contains("R-0001-1"));
        assert!(!root.join("src/orders/infrastructure/store.ts").exists());
        let adr = doc::parse("docs/adr/ADR-0001-order.md", ADR);
        assert!(check_adr(root, &adr).unwrap().unwrap().is_empty());
        attach(root, "SPEC-0001").unwrap();
        let saved = fs::read_to_string(root.join("docs/specs/SPEC-0001-order.md")).unwrap();
        assert_eq!(saved.matches("```mermaid").count(), 2);
        assert!(saved.starts_with(SPEC.trim_end()));
        attach(root, "SPEC-0001").unwrap();
        assert_eq!(
            fs::read_to_string(root.join("docs/specs/SPEC-0001-order.md")).unwrap(),
            saved
        );
        write(
            root,
            "src/orders/infrastructure/store.ts",
            "export const store = {};",
        );
        write(
            root,
            "src/orders/application/place-order.ts",
            "import { store } from '../infrastructure/store';",
        );
        let actual = check_adr(root, &adr).unwrap().unwrap();
        assert_eq!(actual[0].conflict.rule, edge.conflicts[0].rule);
        let current = analyze(root).unwrap().unwrap();
        assert_eq!(
            export_model(root, &current)
                .unwrap()
                .matches("flowchart LR")
                .count(),
            1
        );
        assert!(root.join(".conclave/architecture.json").is_file());
    }

    #[test]
    fn keeps_current_when_proposed_is_invalid_and_ignores_unaccepted_rules() {
        let dir = fixture();
        let root = dir.path();
        write(
            root,
            "docs/specs/SPEC-0001-order.md",
            &SPEC.replace("  T2:", "  T9:"),
        );
        let result = preview(root, "SPEC-0001").unwrap();
        assert!(result.current.is_some());
        assert!(result.proposed.is_none());
        assert!(result.declaration_error.unwrap().contains("T9"));
        assert_eq!(result.declaration_task.as_deref(), Some("T9"));
        assert!(result.declaration_source.unwrap().contains("T9:"));
        write(root, "docs/specs/SPEC-0001-order.md", SPEC);
        write(
            root,
            "docs/adr/ADR-0001-order.md",
            &ADR.replace("status: accepted", "status: proposed"),
        );
        let result = preview(root, "SPEC-0001").unwrap();
        assert!(
            result
                .proposed
                .unwrap()
                .edges
                .iter()
                .all(|edge| edge.conflicts.is_empty())
        );
    }
}
