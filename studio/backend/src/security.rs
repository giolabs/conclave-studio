//! Local report reader for Cloudflare security-audit-skill.
use crate::{pipeline::log::studio_dir, runner};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::Path;
use std::process::Stdio;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_REPORT_BYTES: usize = 4 * 1024 * 1024;
const MAX_MODEL_BYTES: usize = 512 * 1024;

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Full,
    Branch,
}

impl Scope {
    fn file(self) -> &'static str {
        match self {
            Self::Full => "security-full.json",
            Self::Branch => "security-branch.json",
        }
    }
}

#[derive(Clone, Copy, Ord, PartialOrd, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Severity {
    Critical,
    High,
    Medium,
    Low,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Verdict {
    Confirmed,
    NeedsReview,
    Unchecked,
    Refuted,
}

#[derive(Serialize, Deserialize)]
struct Finding {
    id: Option<String>,
    title: String,
    severity: Severity,
    verdict: Verdict,
    file: String,
    line: u32,
    missing_control: String,
    impact: String,
    fix: String,
}

#[derive(Deserialize)]
struct CloudflareFinding {
    id: Option<String>,
    check_id: Option<String>,
    title: String,
    severity: Severity,
    file: String,
    line: u32,
    #[serde(default)]
    missing_control: String,
    impact: String,
    fix: String,
    check: Option<Check>,
}

#[derive(Deserialize)]
struct Check {
    verdict: String,
}

impl CloudflareFinding {
    fn normalize(self) -> Result<Finding> {
        ensure!(
            !self.title.trim().is_empty() && !self.file.trim().is_empty() && self.line > 0,
            "A finding needs a title and a source location"
        );
        let verdict = match self.check.as_ref().map(|check| check.verdict.as_str()) {
            Some("confirmed") => Verdict::Confirmed,
            Some("refuted" | "not_security" | "not security") => Verdict::Refuted,
            Some(_) => Verdict::NeedsReview,
            None => Verdict::Unchecked,
        };
        Ok(Finding {
            id: self.id.or(self.check_id),
            title: self.title,
            severity: self.severity,
            verdict,
            file: self.file,
            line: self.line,
            missing_control: self.missing_control,
            impact: self.impact,
            fix: self.fix,
        })
    }
}

#[derive(Deserialize)]
struct CloudflareReport {
    version: Option<u32>,
    steps: Option<Steps>,
    summary: Option<GateSummary>,
    commit: Option<String>,
    model: Option<String>,
    #[serde(default)]
    gaps: Vec<String>,
    #[serde(default)]
    hidden: Vec<CloudflareFinding>,
    #[serde(default)]
    dropped: usize,
    findings: Vec<CloudflareFinding>,
}

#[derive(Deserialize)]
struct Steps {
    unit: Option<UnitSummary>,
}

#[derive(Deserialize)]
struct UnitSummary {
    total: usize,
}

#[derive(Deserialize)]
struct GateSummary {
    gate: Option<GatePolicy>,
    coverage: Option<Coverage>,
}

#[derive(Deserialize)]
struct GatePolicy {
    fail_on: String,
}

#[derive(Deserialize)]
struct Coverage {
    complete: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Report {
    branch: String,
    imported_at_ms: u64,
    model: Option<String>,
    commit: Option<String>,
    units: Option<usize>,
    gaps: usize,
    partial: bool,
    omitted: usize,
    findings: Vec<Finding>,
}

#[derive(Serialize)]
pub struct Workspace {
    branch: String,
    head: Option<String>,
    full: Option<Report>,
    branch_report: Option<Report>,
    threat_model: Option<ThreatModel>,
    threat_error: Option<String>,
}

#[derive(Serialize)]
struct ThreatModel {
    path: String,
    markdown: String,
}

pub fn workspace(root: &Path) -> Result<Workspace> {
    let branch = branch(root);
    let full = saved(root, Scope::Full)?;
    let branch_report = saved(root, Scope::Branch)?.filter(|report| report.branch == branch);
    let (threat_model, threat_error) = match threat_model(root) {
        Ok(model) => (model, None),
        Err(error) => (None, Some(format!("{error:#}"))),
    };
    Ok(Workspace {
        branch,
        head: git(root, &["rev-parse", "HEAD"]),
        full,
        branch_report,
        threat_model,
        threat_error,
    })
}

pub fn import(root: &Path, scope: Scope, raw: &str) -> Result<Report> {
    let report = normalize(&branch(root), scope, raw)?;
    check_state_path(root)?;
    let encoded = serde_json::to_vec(&report)?;
    ensure!(
        encoded.len() <= MAX_REPORT_BYTES,
        "The normalized report exceeds the workspace size limit"
    );
    let dir = studio_dir(root)?;
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("security-import.lock"))?;
    lock.lock()?;
    let path = dir.join(scope.file());
    let temp = path.with_extension("tmp");
    // Discard staging left by an interrupted import. Opening with create_new refuses existing links.
    if let Err(error) = fs::remove_file(&temp)
        && error.kind() != ErrorKind::NotFound
    {
        return Err(error.into());
    }
    let mut output = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)?;
    output.write_all(&encoded)?;
    drop(output);
    fs::rename(temp, path)?;
    Ok(report)
}

fn normalize(branch: &str, scope: Scope, raw: &str) -> Result<Report> {
    ensure!(
        raw.len() <= MAX_REPORT_BYTES,
        "The report must be 4 MiB or smaller"
    );
    let input: CloudflareReport = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .context("Expected a Cloudflare security-audit JSON report")?;
    let units = input
        .steps
        .and_then(|steps| steps.unit)
        .map(|units| units.total);
    let gate = input
        .summary
        .as_ref()
        .and_then(|summary| summary.gate.as_ref());
    match scope {
        Scope::Full => ensure!(
            input.version == Some(1) && units.is_some(),
            "Select a version 1 Cloudflare final.json for a full audit"
        ),
        Scope::Branch => ensure!(
            gate.is_some_and(|policy| !policy.fail_on.is_empty()) && units.is_none(),
            "Select the Cloudflare diff gate JSON for a branch review"
        ),
    }
    let mut findings = input
        .findings
        .into_iter()
        .chain(input.hidden)
        .map(CloudflareFinding::normalize)
        .collect::<Result<Vec<_>>>()?;
    findings.sort_by_key(|finding| finding.severity);
    Ok(Report {
        branch: branch.to_owned(),
        imported_at_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)?
            .as_millis()
            .try_into()?,
        model: input.model,
        commit: input.commit,
        units,
        gaps: input.gaps.len(),
        partial: input
            .summary
            .and_then(|summary| summary.coverage)
            .is_some_and(|coverage| !coverage.complete),
        omitted: input.dropped,
        findings,
    })
}

fn check_state_path(root: &Path) -> Result<()> {
    for relative in [".conclave", crate::pipeline::log::STUDIO_DIR] {
        ensure!(
            !root
                .join(relative)
                .symlink_metadata()
                .is_ok_and(|info| info.file_type().is_symlink()),
            "The Studio state directory must be inside the repository"
        );
    }
    Ok(())
}

fn saved(root: &Path, scope: Scope) -> Result<Option<Report>> {
    check_state_path(root)?;
    let path = root
        .join(crate::pipeline::log::STUDIO_DIR)
        .join(scope.file());
    read_text(&path, MAX_REPORT_BYTES)?
        .map(|raw| serde_json::from_str(&raw).context("Invalid saved security report"))
        .transpose()
}

fn read_text(path: &Path, limit: usize) -> Result<Option<String>> {
    match path.symlink_metadata() {
        Ok(info) => ensure!(info.is_file(), "Expected a regular file"),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    }
    let mut bytes = Vec::new();
    File::open(path)?
        .take((limit + 1) as u64)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= limit,
        "The file exceeds the workspace size limit"
    );
    Ok(Some(String::from_utf8(bytes)?))
}

fn threat_model(root: &Path) -> Result<Option<ThreatModel>> {
    let root = root.canonicalize()?;
    for path in [
        "THREAT-MODEL.md",
        "docs/threat-model.md",
        "docs/security/threat-model.md",
        ".security/threat-model.md",
    ] {
        let candidate = root.join(path);
        match candidate.canonicalize() {
            Ok(resolved) => ensure!(
                resolved.starts_with(&root),
                "The threat model must be inside the repository"
            ),
            Err(error) if error.kind() == ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        }
        if let Some(markdown) = read_text(&candidate, MAX_MODEL_BYTES)? {
            return Ok(Some(ThreatModel {
                path: path.to_owned(),
                markdown,
            }));
        }
    }
    Ok(None)
}

fn branch(root: &Path) -> String {
    git(root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .or_else(|| git(root, &["rev-parse", "--short", "HEAD"]))
        .unwrap_or_default()
}

fn git(root: &Path, args: &[&str]) -> Option<String> {
    let output = runner::command(Path::new("git"))
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}
