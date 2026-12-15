//! SlopLens runs locally and reports through its versioned JSON CLI.
use crate::{pipeline::log::studio_dir, runner};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Branch,
    Repository,
}

#[derive(Serialize)]
pub struct Status {
    branch: String,
    base: Option<String>,
    version: Option<String>,
    history: Vec<Run>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Run {
    at_ms: u64,
    branch: String,
    scope: Scope,
    score: f64,
}

#[derive(Serialize, Deserialize)]
pub struct Report {
    version: String,
    summary: Summary,
    files: Vec<ReportFile>,
    #[serde(default)]
    authors: BTreeMap<String, BTreeMap<usize, String>>,
    #[serde(default)]
    max_score: Option<f64>,
    #[serde(default)]
    passed: bool,
}

#[derive(Serialize, Deserialize)]
struct Summary {
    score: f64,
    band: String,
    files: usize,
    errors: usize,
    warnings: usize,
    by_rule: BTreeMap<String, usize>,
}

#[derive(Serialize, Deserialize)]
struct ReportFile {
    file: String,
    findings: Vec<Finding>,
}

#[derive(Serialize, Deserialize)]
struct Finding {
    line: usize,
    col: usize,
    severity: String,
    rule: String,
    name: String,
    message: String,
    fix: String,
}

#[derive(Serialize)]
pub struct Detail {
    why: Option<String>,
    guidance: Option<String>,
    lines: Vec<(usize, String)>,
}

pub fn status(root: &Path, home: &Path) -> Result<Status> {
    let version = match executable(home) {
        Some(path) => Some(
            stdout(scanner(&path, root, &["--version"]).output()?)?
                .trim()
                .to_owned(),
        ),
        None => None,
    };
    let (branch, base) = checkout(root);
    let history = history(root)?;
    Ok(Status {
        branch,
        base,
        version,
        history,
    })
}

pub fn scan(root: &Path, home: &Path, scope: Scope) -> Result<Report> {
    let path = executable(home).context("SlopLens is missing. Install it and retry.")?;
    let (branch, base) = checkout(root);
    let mut args = vec!["--format", "json", "--no-color"];
    if scope == Scope::Branch {
        args.extend([
            "--diff",
            base.as_deref().context(
                "This repository has no commit to compare against. Run a repository scan.",
            )?,
        ]);
    }
    let output = scanner(&path, root, &args)
        .output()
        .context("Run SlopLens")?;
    let passed = output.status.success();
    if !passed && output.status.code() != Some(1) {
        bail!("{}", String::from_utf8_lossy(&output.stderr).trim());
    }
    let mut report: Report =
        serde_json::from_slice(&output.stdout).context("Read the SlopLens JSON report")?;
    report.passed = passed;
    report.max_score = configured_limit(root)?;
    for file in &report.files {
        if !file.findings.is_empty()
            && let Some(authors) = blame(root, file)
        {
            report.authors.insert(file.file.clone(), authors);
        }
    }
    append_run(
        root,
        &Run {
            at_ms: now_ms(),
            branch,
            scope,
            score: report.summary.score,
        },
    )?;
    Ok(report)
}

pub fn detail(root: &Path, home: &Path, file: &str, line: usize, rule: &str) -> Result<Detail> {
    let (why, guidance) = explain(root, home, rule)?;
    let lines = source_path(root, file)
        .and_then(|path| {
            ensure!(
                path.extension()
                    .and_then(|extension| extension.to_str())
                    .is_some_and(|extension| {
                        matches!(
                            extension,
                            "ts" | "tsx"
                                | "mts"
                                | "cts"
                                | "js"
                                | "jsx"
                                | "mjs"
                                | "cjs"
                                | "py"
                                | "rs"
                        )
                    }),
                "SlopLens excerpts require a source file"
            );
            excerpt(&path, line)
        })
        .unwrap_or_default();
    Ok(Detail {
        why,
        guidance,
        lines,
    })
}

pub fn add_guidance(root: &Path, home: &Path, rule: &str) -> Result<String> {
    let (_, guidance) = explain(root, home, rule)?;
    let guidance = guidance.context("SlopLens does not provide guidance for this rule")?;
    let _lock = local_lock(root, "slop-guidance.lock")?;
    let relative = if !root.join("CLAUDE.md").exists() && root.join(".claude/CLAUDE.md").is_file() {
        ".claude/CLAUDE.md"
    } else {
        "CLAUDE.md"
    };
    let path = root.join(relative);
    let existing = match path.symlink_metadata() {
        Ok(_) => fs::read_to_string(source_path(root, relative)?)?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error.into()),
    };
    if !existing.contains(&guidance) {
        let separator = if existing.is_empty() { "" } else { "\n\n" };
        let entry = format!("{separator}- {guidance} (SlopLens {rule})\n");
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?
            .write_all(entry.as_bytes())?;
    }
    Ok(relative.to_owned())
}

fn executable(home: &Path) -> Option<PathBuf> {
    let path = runner::search_path()
        .or_else(|| std::env::var("PATH").ok())
        .unwrap_or_default();
    let name = if cfg!(windows) {
        "sloplens.exe"
    } else {
        "sloplens"
    };
    std::env::split_paths(&path)
        .filter(|entry| entry.is_absolute())
        .chain([home.join(".local/bin")])
        .map(|entry| entry.join(name))
        .find(|entry| entry.is_file())
}

fn scanner(path: &Path, root: &Path, args: &[&str]) -> Command {
    let mut cmd = runner::command(path);
    cmd.args(args)
        .current_dir(root)
        .env_remove("CLAUDE_PROJECT_DIR")
        .stdin(Stdio::null());
    cmd
}

fn stdout(output: Output) -> Result<String> {
    ensure!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr).trim()
    );
    String::from_utf8(output.stdout).context("Expected UTF-8 output")
}

fn git(root: &Path, args: &[&str]) -> Option<String> {
    let output = runner::command(Path::new("git"))
        .args(["--no-optional-locks", "-c", "core.fsmonitor="])
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

fn checkout(root: &Path) -> (String, Option<String>) {
    let branch = git(root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .or_else(|| git(root, &["rev-parse", "--short", "HEAD"]))
        .map(|branch| branch.trim().to_owned())
        .unwrap_or_default();
    let base = ["origin/main", "main", "origin/master", "master", "HEAD"]
        .into_iter()
        .find_map(|name| git(root, &["merge-base", "HEAD", name]).map(|sha| sha.trim().to_owned()));
    (branch, base)
}

fn configured_limit(root: &Path) -> Result<Option<f64>> {
    for name in [".sloplens.json", "sloplens.json"] {
        match fs::read(root.join(name)) {
            Ok(bytes) => {
                return Ok(
                    serde_json::from_slice::<serde_json::Value>(&bytes)?["max_score"].as_f64(),
                );
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        }
    }
    Ok(None)
}

fn source_path(root: &Path, relative: &str) -> Result<PathBuf> {
    let relative = Path::new(relative);
    ensure!(
        !relative.as_os_str().is_empty()
            && relative
                .components()
                .all(|part| matches!(part, Component::Normal(_))),
        "Expected a repository file"
    );
    let root = root.canonicalize()?;
    let path = root.join(relative).canonicalize()?;
    ensure!(
        path.starts_with(&root) && path.is_file(),
        "Expected a repository file"
    );
    Ok(path)
}

fn excerpt(file: &Path, line: usize) -> Result<Vec<(usize, String)>> {
    let start = line.saturating_sub(4).max(1);
    BufReader::new(File::open(file)?.take(1024 * 1024))
        .lines()
        .enumerate()
        .skip(start - 1)
        .take(9)
        .map(|(index, text)| Ok((index + 1, text?)))
        .collect()
}

fn blame(root: &Path, file: &ReportFile) -> Option<BTreeMap<usize, String>> {
    source_path(root, &file.file).ok()?;
    let mut wanted: std::collections::BTreeSet<_> =
        file.findings.iter().map(|finding| finding.line).collect();
    let mut args = vec!["blame".to_owned(), "--line-porcelain".into()];
    for line in &wanted {
        args.extend(["-L".into(), format!("{line},+1")]);
    }
    args.extend(["--".into(), file.file.clone()]);
    let args: Vec<_> = args.iter().map(String::as_str).collect();
    let output = git(root, &args)?;
    let mut authors = BTreeMap::new();
    let mut lines = output.lines();
    while let Some(header) = lines.next() {
        let number = header
            .split_ascii_whitespace()
            .nth(2)
            .and_then(|value| value.parse().ok());
        let author = lines
            .by_ref()
            .take_while(|line| !line.starts_with('\t'))
            .find_map(|line| line.strip_prefix("author "));
        // The rest of this porcelain block ends at the source line.
        if author.is_some() {
            for line in lines.by_ref() {
                if line.starts_with('\t') {
                    break;
                }
            }
        }
        if let (Some(number), Some(author)) = (number, author)
            && wanted.remove(&number)
        {
            authors.insert(number, author.to_owned());
        }
    }
    Some(authors)
}

fn explain(root: &Path, home: &Path, rule: &str) -> Result<(Option<String>, Option<String>)> {
    ensure!(
        rule.strip_prefix("SL").is_some_and(
            |digits| digits.len() == 3 && digits.bytes().all(|byte| byte.is_ascii_digit())
        ),
        "Invalid SlopLens rule"
    );
    let path = executable(home).context("SlopLens is missing")?;
    let text = stdout(scanner(&path, root, &["--explain", rule, "--no-color"]).output()?)?;
    let section = |prefix| {
        text.lines()
            .find_map(|line| line.strip_prefix(prefix))
            .map(str::trim)
            .map(str::to_owned)
    };
    Ok((
        section("**Why it matters:**"),
        section("**Rule for CLAUDE.md:**"),
    ))
}

fn local_lock(root: &Path, name: &str) -> Result<File> {
    let path = studio_dir(root)?.join(name);
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)?;
    lock.lock()?;
    Ok(lock)
}

fn history(root: &Path) -> Result<Vec<Run>> {
    let path = root.join(".conclave/studio/slop-history.jsonl");
    if !path.exists() {
        return Ok(Vec::new());
    }
    let _lock = local_lock(root, "slop-history.lock")?;
    read_runs(&path)
}

fn read_runs(path: &Path) -> Result<Vec<Run>> {
    match fs::read_to_string(path) {
        Ok(raw) => raw
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| serde_json::from_str(line).context("Read local SlopLens history"))
            .collect(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error.into()),
    }
}

fn append_run(root: &Path, run: &Run) -> Result<()> {
    let _lock = local_lock(root, "slop-history.lock")?;
    let mut output = OpenOptions::new()
        .append(true)
        .create(true)
        .open(studio_dir(root)?.join("slop-history.jsonl"))?;
    let mut line = serde_json::to_vec(run)?;
    line.push(b'\n');
    output.write_all(&line)?;
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
