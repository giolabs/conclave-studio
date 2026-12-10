use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize)]
pub struct Detection {
    pub framework: String,
    pub stack: Vec<String>,
    /// Agent harness files found: CLAUDE.md, AGENTS.md, .claude/rules/*.md ...
    pub harness: Vec<String>,
}

const STACK_SIGNALS: &[(&str, &str)] = &[
    ("Cargo.toml", "Rust"),
    ("package.json", "Node.js"),
    ("tsconfig.json", "TypeScript"),
    ("next.config.js", "Next.js"),
    ("next.config.mjs", "Next.js"),
    ("next.config.ts", "Next.js"),
    ("nest-cli.json", "NestJS"),
    ("go.mod", "Go"),
    ("pyproject.toml", "Python"),
    ("requirements.txt", "Python"),
    ("pubspec.yaml", "Flutter/Dart"),
    ("pom.xml", "Java"),
    ("build.gradle", "Java/Kotlin"),
    ("build.gradle.kts", "Kotlin"),
    ("Gemfile", "Ruby"),
    ("composer.json", "PHP"),
    ("mix.exs", "Elixir"),
];

pub fn framework(root: &Path) -> String {
    let openspec = root.join("openspec").is_dir();
    let speckit = root.join(".specify").is_dir();
    let gsd = root.join(".planning").is_dir();
    match (openspec, speckit, gsd) {
        (true, false, false) => "openspec",
        (false, true, false) => "spec-kit",
        (false, false, true) => "gsd",
        (false, false, false) => "none",
        _ => "multiple",
    }
    .to_string()
}

pub fn run(root: &Path) -> Detection {
    let mut stack: Vec<String> = Vec::new();
    for (file, name) in STACK_SIGNALS {
        if root.join(file).exists() && !stack.iter().any(|s| s == name) {
            stack.push((*name).to_string());
        }
    }
    let mut harness = Vec::new();
    for f in ["CLAUDE.md", "AGENTS.md", ".claude/CLAUDE.md", ".cursorrules"] {
        if root.join(f).exists() {
            harness.push(f.to_string());
        }
    }
    if let Ok(rd) = std::fs::read_dir(root.join(".claude/rules")) {
        let mut rules: Vec<String> = rd
            .flatten()
            .map(|e| format!(".claude/rules/{}", e.file_name().to_string_lossy()))
            .filter(|p| p.ends_with(".md"))
            .collect();
        rules.sort();
        harness.extend(rules);
    }
    Detection { framework: framework(root), stack, harness }
}
