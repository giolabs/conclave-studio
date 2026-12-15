//! Running the `## Verify` commands of an ADR. Shared by `conclave check` and Conclave Studio.

use crate::doc::{Doc, Kind};
use anyhow::{Context, Result, bail};
use serde::Serialize;
use std::path::Path;
use std::process::Command;

/// Lines kept from the end of a command's stdout and stderr.
const TAIL_LINES: usize = 10;

/// The result of one Verify command.
#[derive(Debug, Clone, Serialize)]
pub struct Outcome {
    pub id: Option<String>,
    pub path: String,
    pub command: String,
    pub ok: bool,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

/// Which ADRs `conclave check` runs: one by id, or every accepted one (plus proposed with `all`).
pub fn selected<'a>(adrs: impl IntoIterator<Item = &'a Doc>, all: bool) -> Vec<&'a Doc> {
    adrs.into_iter()
        .filter(|d| matches!(d.status.as_deref(), Some("accepted")) || (all && d.status.as_deref() == Some("proposed")))
        .collect()
}

/// Run every Verify command of one ADR from the repo root, in order.
pub fn run(root: &Path, d: &Doc) -> Result<Vec<Outcome>> {
    if d.kind != Some(Kind::Adr) {
        bail!("{} is not an ADR: only ADRs have Verify commands", d.id.as_deref().unwrap_or(&d.path));
    }
    let policy = crate::architecture::check_adr(root, d)?;
    let id = d.id.as_deref().unwrap_or(&d.path);
    let check = format!("conclave arch --check {id}");
    let mut outcomes = d.verify.iter().filter(|cmd| policy.is_none() || cmd.trim() != check)
        .map(|cmd| run_one(root, d, cmd)).collect::<Result<Vec<_>>>()?;
    if let Some(failures) = policy {
        let ok = failures.is_empty();
        let stderr = failures.iter().map(|item| format!("{}: {} → {}", item.conflict.rule, item.edge.from, item.edge.to))
            .collect::<Vec<_>>().join("\n");
        outcomes.push(Outcome { id: d.id.clone(), path: d.path.clone(), command: check, ok, code: Some(i32::from(!ok)), stdout: String::new(), stderr });
    }
    Ok(outcomes)
}

fn run_one(root: &Path, d: &Doc, cmd: &str) -> Result<Outcome> {
    let o = Command::new("sh").arg("-c").arg(cmd).current_dir(root).output().with_context(|| format!("could not run `{cmd}`"))?;
    Ok(Outcome {
        id: d.id.clone(),
        path: d.path.clone(),
        command: cmd.to_string(),
        ok: o.status.success(),
        code: o.status.code(),
        stdout: tail(&o.stdout),
        stderr: tail(&o.stderr),
    })
}

fn tail(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(TAIL_LINES)..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::parse;

    fn adr(status: &str, verify: &str) -> Doc {
        parse("docs/adr/ADR-0009-x.md", &format!("---\nkind: adr\nid: ADR-0009\nstatus: {status}\n---\n# ADR-0009: X\n\n## Verify\n```bash\n{verify}\n```\n"))
    }

    #[test]
    fn check_runs_each_verify_command_and_reports_failures() {
        let d = adr("proposed", "true\nprintf 'a\\nb\\n'; exit 3");
        let out = run(Path::new("."), &d).unwrap();
        assert_eq!(out.len(), 2);
        assert!(out[0].ok);
        assert_eq!((out[1].ok, out[1].code, out[1].stdout.as_str()), (false, Some(3), "a\nb"));
    }

    #[test]
    fn check_refuses_documents_that_are_not_adrs() {
        let spec = parse("x.md", "---\nkind: spec\nid: SPEC-0001\nstatus: draft\n---\n# SPEC-0001: X\n");
        assert!(run(Path::new("."), &spec).is_err());
    }

    #[test]
    fn check_selects_accepted_and_optionally_proposed() {
        let docs = [adr("accepted", "true"), adr("proposed", "true"), adr("superseded", "true")];
        assert_eq!(selected(&docs, false).len(), 1);
        assert_eq!(selected(&docs, true).len(), 2);
    }

    #[test]
    fn check_keeps_only_the_last_lines() {
        let many: String = (1..=15).map(|n| format!("{n}\n")).collect();
        assert_eq!(tail(many.as_bytes()).lines().next(), Some("6"));
    }
}
