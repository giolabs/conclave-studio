//! Export a conclave spec (and the ADRs it lists) to the native layout of an SDD
//! framework, validated against that framework's documented rules (ADR-0002).
//!
//! Formats verified against: OpenSpec 2.3.0 (`@fission-ai/openspec`), Spec Kit 1.5.0
//! (`specify-cli`), GSD Core 1.24.0 (`@opengsd/gsd-core`).

use crate::doc::{self, Doc};
use crate::templates::slugify;
use serde::Serialize;
use std::path::Path;

pub const FRAMEWORKS: &[&str] = &["openspec", "spec-kit", "gsd"];

#[derive(Debug, Serialize)]
pub struct File {
    pub path: String,
    pub body: String,
}

#[derive(Debug, Serialize, Default)]
pub struct Plan {
    pub framework: String,
    pub dir: String,
    pub files: Vec<File>,
    /// The framework would reject the result: nothing gets written.
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

pub struct Scenario {
    pub name: String,
    /// `(KEYWORD, text)`, keyword uppercased: GIVEN, WHEN, THEN, AND.
    pub steps: Vec<(String, String)>,
    pub raw: String,
}

pub struct Requirement {
    pub name: String,
    pub text: String,
    pub scenarios: Vec<Scenario>,
}

/// The parts of a spec that every framework needs.
pub struct Spec {
    pub id: String,
    pub title: String,
    pub why: String,
    pub scope: Vec<String>,
    pub non_goals: Vec<String>,
    pub business_rules: Vec<String>,
    pub requirements: Vec<Requirement>,
    pub tasks: Vec<String>,
}

pub struct Adr {
    pub id: String,
    pub title: String,
    pub path: String,
    pub context: Vec<String>,
    pub decision: String,
    pub rules: Vec<String>,
    pub alternatives: Vec<String>,
    pub consequences: Vec<String>,
}

/// `## Heading` → content, skipping headings inside code fences.
fn sections(body: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut in_fence = false;
    for line in body.lines() {
        let t = line.trim_start();
        if t.starts_with("```") {
            in_fence = !in_fence;
        }
        if !in_fence && let Some(h) = t.strip_prefix("## ") {
            out.push((h.trim().to_ascii_lowercase(), String::new()));
            continue;
        }
        if let Some((_, c)) = out.last_mut() {
            c.push_str(line);
            c.push('\n');
        }
    }
    out
}

fn section(secs: &[(String, String)], name: &str) -> String {
    secs.iter().find(|(h, _)| h == name).map(|(_, c)| c.trim().to_string()).unwrap_or_default()
}

/// Bullet (`- x`, `* x`) and numbered (`1. x`) items, without the marker.
fn items(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|l| {
            let t = l.trim();
            if let Some(x) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
                return Some(x.trim_start_matches("[ ] ").trim_start_matches("[x] ").trim().to_string());
            }
            let digits = t.chars().take_while(|c| c.is_ascii_digit()).count();
            if digits > 0 { t[digits..].strip_prefix(". ").map(|x| x.trim().to_string()) } else { None }
        })
        .filter(|x| !x.is_empty())
        .collect()
}

fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_requirements(text: &str) -> Vec<Requirement> {
    let mut reqs: Vec<Requirement> = Vec::new();
    for line in text.lines() {
        let t = line.trim();
        if let Some(name) = t.strip_prefix("### Requirement:") {
            reqs.push(Requirement { name: name.trim().to_string(), text: String::new(), scenarios: Vec::new() });
            continue;
        }
        let Some(req) = reqs.last_mut() else { continue };
        if let Some(name) = t.strip_prefix("#### Scenario:") {
            req.scenarios.push(Scenario { name: name.trim().to_string(), steps: Vec::new(), raw: String::new() });
            continue;
        }
        match req.scenarios.last_mut() {
            None => {
                req.text.push_str(t);
                req.text.push('\n');
            }
            Some(sc) => {
                if t.is_empty() {
                    continue;
                }
                sc.raw.push_str(t);
                sc.raw.push('\n');
                let step = t.trim_start_matches("- ").trim_start_matches("* ");
                if let Some(rest) = step.strip_prefix("**")
                    && let Some((kw, txt)) = rest.split_once("**")
                {
                    sc.steps.push((kw.trim().to_ascii_uppercase(), txt.trim().to_string()));
                }
            }
        }
    }
    for r in &mut reqs {
        r.text = r.text.trim().to_string();
    }
    reqs
}

pub fn spec_from(d: &Doc) -> Spec {
    let secs = sections(&d.text);
    let scope_all = section(&secs, "scope");
    let (scope, non_goals) = match scope_all.split_once("### Non-goals") {
        Some((a, b)) => (items(a), items(b)),
        None => (items(&scope_all), Vec::new()),
    };
    let id = d.id.clone().unwrap_or_default();
    let title = d.title.clone().unwrap_or_default();
    let title = title.strip_prefix(&format!("{id}:")).map(str::trim).unwrap_or(&title).to_string();
    Spec {
        id,
        title,
        why: section(&secs, "why"),
        scope,
        non_goals,
        business_rules: items(&section(&secs, "business rules")),
        requirements: parse_requirements(&section(&secs, "requirements")),
        tasks: items(&section(&secs, "tasks")),
    }
}

pub fn adr_from(d: &Doc) -> Adr {
    let secs = sections(&d.text);
    let id = d.id.clone().unwrap_or_default();
    let title = d.title.clone().unwrap_or_default();
    let title = title.strip_prefix(&format!("{id}:")).map(str::trim).unwrap_or(&title).to_string();
    Adr {
        id,
        title,
        path: d.path.clone(),
        context: items(&section(&secs, "context")),
        decision: one_line(&section(&secs, "decision")),
        rules: d.rules.clone(),
        alternatives: items(&section(&secs, "alternatives")),
        consequences: items(&section(&secs, "consequences")),
    }
}

fn marker(id: &str) -> String {
    format!("<!-- conclave: {id} -->")
}

fn bullets(items: &[String]) -> String {
    items.iter().map(|i| format!("- {i}\n")).collect()
}

/// Rules every framework shares: SHALL/MUST and at least one GIVEN|WHEN + THEN scenario.
fn check_requirements(s: &Spec, errors: &mut Vec<String>) {
    if s.requirements.is_empty() {
        errors.push("the spec has no `### Requirement:`".into());
    }
    for r in &s.requirements {
        if r.text.is_empty() {
            errors.push(format!("requirement `{}`: missing text before the first scenario", r.name));
        } else if !(r.text.contains("SHALL") || r.text.contains("MUST")) {
            errors.push(format!("requirement `{}`: the text needs SHALL or MUST", r.name));
        }
        if r.scenarios.is_empty() {
            errors.push(format!("requirement `{}`: needs at least one `#### Scenario:`", r.name));
        }
        for sc in &r.scenarios {
            let has = |k: &str| sc.steps.iter().any(|(kw, _)| kw == k);
            if !(has("GIVEN") || has("WHEN")) || !has("THEN") {
                errors.push(format!("scenario `{}`: needs a **GIVEN** or **WHEN** step and a **THEN** step", sc.name));
            }
        }
    }
}

// ---------------------------------------------------------------- OpenSpec 2.3.0

fn openspec(root: &Path, s: &Spec, adrs: &[Adr], capability: &str, date: &str) -> Plan {
    let mut p = Plan { framework: "openspec".into(), ..Default::default() };
    let change = format!("{}-{}", s.id.to_ascii_lowercase(), slugify(&s.title));
    p.dir = format!("openspec/changes/{change}");
    let existing = root.join("openspec/specs").join(capability).join("spec.md").exists();
    let m = marker(&s.id);
    openspec_checks(s, capability, existing, &mut p);
    p.files.push(File { path: format!("{}/.openspec.yaml", p.dir), body: format!("# {m}\nschema: spec-driven\ncreated: {date}\n") });
    p.files.push(File { path: format!("{}/proposal.md", p.dir), body: openspec_proposal(s, adrs, capability, existing, &m) });
    p.files.push(File { path: format!("{}/specs/{capability}/spec.md", p.dir), body: openspec_spec_delta(s, existing, &m) });
    p.files.push(File { path: format!("{}/tasks.md", p.dir), body: openspec_tasks(s, &m) });
    if !adrs.is_empty() {
        p.files.push(File { path: format!("{}/design.md", p.dir), body: openspec_design(adrs, &m) });
    }
    p
}

fn openspec_checks(s: &Spec, capability: &str, existing: bool, p: &mut Plan) {
    // dist/core/validation/constants.js: MIN/MAX_WHY_SECTION_LENGTH, MAX_REQUIREMENT_TEXT_LENGTH, MIN_PURPOSE_LENGTH.
    let why_len = s.why.chars().count();
    if !(50..=1000).contains(&why_len) {
        p.errors.push(format!("`## Why` has {why_len} characters; OpenSpec requires between 50 and 1000"));
    }
    if s.scope.is_empty() {
        p.errors.push("`## Scope` is empty; OpenSpec requires `## What Changes`".into());
    }
    check_requirements(s, &mut p.errors);
    for r in &s.requirements {
        if r.text.chars().count() > 500 {
            p.errors.push(format!("requirement `{}`: more than 500 characters; `openspec validate --strict` rejects it", r.name));
        }
    }
    if s.requirements.len() > 10 {
        p.warnings.push("more than 10 requirements; OpenSpec suggests splitting the change".into());
    }
    if !capability.split('/').all(|seg| !seg.is_empty() && seg.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')) {
        p.errors.push(format!("capability `{capability}` must be kebab-case (e.g. `user-auth`)"));
    }
    if !existing && s.why.chars().count() < 50 {
        p.errors.push("new capability: `## Purpose` (taken from Why) needs 50 characters or more".into());
    }
    if s.tasks.is_empty() {
        p.errors.push("`## Tasks` is empty; OpenSpec tracks progress with the tasks.md checkboxes".into());
    }
}

fn openspec_proposal(s: &Spec, adrs: &[Adr], capability: &str, existing: bool, m: &str) -> String {
    let what = {
        let mut w = bullets(&s.scope);
        if !s.business_rules.is_empty() {
            w.push_str("\n**Business rules:**\n");
            w.push_str(&bullets(&s.business_rules));
        }
        if !s.non_goals.is_empty() {
            w.push_str("\n**Out of scope:**\n");
            w.push_str(&bullets(&s.non_goals));
        }
        w
    };
    let (new_caps, mod_caps) = if existing {
        (String::new(), format!("- `{capability}`: {}\n", s.title))
    } else {
        (format!("- `{capability}`: {}\n", s.title), String::new())
    };
    let impact = if adrs.is_empty() {
        format!("- Source: conclave {}\n", s.id)
    } else {
        format!("- Source: conclave {}\n- Decisions: {} (see design.md)\n", s.id, adrs.iter().map(|a| a.id.as_str()).collect::<Vec<_>>().join(", "))
    };
    format!(
        "# Proposal: {title}\n\n{m}\n\n## Why\n\n{why}\n\n## What Changes\n\n{what}\n## Capabilities\n\n### New Capabilities\n{new_caps}\n### Modified Capabilities\n{mod_caps}\n## Impact\n\n{impact}",
        title = s.title,
        why = s.why,
    )
}

fn openspec_spec_delta(s: &Spec, existing: bool, m: &str) -> String {
    let mut spec = format!("# Spec Delta\n\n{m}\n\n");
    if !existing {
        spec.push_str(&format!("## Purpose\n\n{}\n\n", one_line(&s.why)));
    }
    spec.push_str("## ADDED Requirements\n");
    for r in &s.requirements {
        spec.push_str(&format!("\n### Requirement: {}\n{}\n", r.name, r.text));
        for sc in &r.scenarios {
            spec.push_str(&format!("\n#### Scenario: {}\n{}", sc.name, sc.raw));
        }
    }
    spec
}

fn openspec_tasks(s: &Spec, m: &str) -> String {
    let mut tasks = format!("# Tasks\n\n{m}\n\n## 1. {}\n\n", s.title);
    for (i, t) in s.tasks.iter().enumerate() {
        tasks.push_str(&format!("- [ ] 1.{} {t}\n", i + 1));
    }
    tasks
}

fn openspec_design(adrs: &[Adr], m: &str) -> String {
    let mut d = format!("# Design\n\n{m}\n\n## Context\n\n");
    for a in adrs {
        for c in &a.context {
            d.push_str(&format!("- {c} ({})\n", a.id));
        }
    }
    d.push_str("\n## Decisions\n");
    for a in adrs {
        d.push_str(&format!("\n### {}: {}\n\n{}\n\nSource: `{}`\n\n**Rules:**\n{}", a.id, a.title, a.decision, a.path, bullets(&a.rules)));
        if !a.alternatives.is_empty() {
            d.push_str(&format!("\n**Alternatives considered:**\n{}", bullets(&a.alternatives)));
        }
    }
    d.push_str("\n## Risks / Trade-offs\n\n");
    for a in adrs {
        for c in &a.consequences {
            d.push_str(&format!("- {c} ({})\n", a.id));
        }
    }
    d
}

// ---------------------------------------------------------------- Spec Kit 1.5.0

/// Directory of a previous export (it carries our marker), else `None`.
fn find_marked(root: &Path, parent: &str, file_suffix: &str, id: &str) -> Option<String> {
    let m = marker(id);
    let mut dirs: Vec<_> = std::fs::read_dir(root.join(parent)).ok()?.flatten().filter(|e| e.path().is_dir()).collect();
    dirs.sort_by_key(|e| e.file_name());
    for e in dirs {
        for f in std::fs::read_dir(e.path()).ok()?.flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            if name.ends_with(file_suffix) && std::fs::read_to_string(f.path()).map(|b| b.contains(&m)).unwrap_or(false) {
                return Some(format!("{parent}/{}", e.file_name().to_string_lossy()));
            }
        }
    }
    None
}

/// Highest numeric prefix (`NNN-...`) among the subdirectories of `parent`.
fn highest_prefix(root: &Path, parent: &str) -> u64 {
    std::fs::read_dir(root.join(parent))
        .map(|rd| {
            rd.flatten()
                .filter(|e| e.path().is_dir())
                .filter_map(|e| {
                    let n = e.file_name().to_string_lossy().to_string();
                    let digits: String = n.chars().take_while(|c| c.is_ascii_digit()).collect();
                    n[digits.len()..].starts_with('-').then(|| digits.parse::<u64>().ok()).flatten()
                })
                .max()
                .unwrap_or(0)
        })
        .unwrap_or(0)
}

fn speckit_step(kw: &str) -> String {
    let mut c = kw.to_ascii_lowercase();
    c[..1].make_ascii_uppercase();
    format!("**{c}**")
}

fn spec_kit(root: &Path, s: &Spec, adrs: &[Adr], date: &str) -> Plan {
    let mut p = Plan { framework: "spec-kit".into(), ..Default::default() };
    // scripts/bash/create-new-feature.sh: specs/<NNN>-<slug>, at least 3 digits, next after the highest.
    p.dir = find_marked(root, "specs", "spec.md", &s.id).unwrap_or_else(|| format!("specs/{:03}-{}", highest_prefix(root, "specs") + 1, slugify(&s.title)));
    let branch = p.dir.trim_start_matches("specs/").to_string();
    let m = marker(&s.id);
    check_requirements(s, &mut p.errors);
    let (stories, fr, sc, n_sc) = speckit_requirements(s);
    let assumptions = speckit_assumptions(s, adrs);
    if n_sc == 0 {
        p.errors.push("Spec Kit requires `## Success Criteria`: no scenario has a THEN step".into());
    }
    p.warnings.push("Spec Kit: priorities P1, P2... come from the order of the requirements in the spec".into());

    let spec = format!(
        "# Feature Specification: {title}\n\n**Feature Branch**: `{branch}`\n\n**Created**: {date}\n\n**Status**: Draft\n\n**Input**: conclave {id}\n\n{m}\n\n## User Scenarios & Testing *(mandatory)*\n\n{stories}## Requirements *(mandatory)*\n\n### Functional Requirements\n\n{fr}\n## Success Criteria *(mandatory)*\n\n### Measurable Outcomes\n\n{sc}\n## Assumptions\n\n{assumptions}",
        title = s.title,
        id = s.id,
    );
    let mut tasks = format!("# Tasks: {}\n\n{m}\n\n**Input**: Design documents from `/{}/`\n\n## Phase 1: Implementation\n\n", s.title, p.dir);
    for (i, t) in s.tasks.iter().enumerate() {
        tasks.push_str(&format!("- [ ] T{:03} {t}\n", i + 1));
    }
    if spec.contains("[NEEDS CLARIFICATION") {
        p.errors.push("a `[NEEDS CLARIFICATION` is left; Spec Kit treats it as an open question".into());
    }
    p.files.push(File { path: format!("{}/spec.md", p.dir), body: spec });
    p.files.push(File { path: format!("{}/tasks.md", p.dir), body: tasks });
    if !adrs.is_empty() {
        p.files.push(File { path: format!("{}/research.md", p.dir), body: speckit_research(s, adrs, &m) });
    }
    p
}

/// User stories, functional requirements, success criteria and how many criteria there are.
fn speckit_requirements(s: &Spec) -> (String, String, String, usize) {
    let mut stories = String::new();
    let mut fr = String::new();
    let mut sc = String::new();
    let mut n_sc = 0;
    for (i, r) in s.requirements.iter().enumerate() {
        stories.push_str(&format!("### User Story {n} - {name} (Priority: P{n})\n\n{text}\n\n**Acceptance Scenarios**:\n\n", n = i + 1, name = r.name, text = one_line(&r.text)));
        for (j, scn) in r.scenarios.iter().enumerate() {
            let steps: Vec<String> = scn.steps.iter().map(|(k, t)| format!("{} {t}", speckit_step(k))).collect();
            stories.push_str(&format!("{}. {}\n", j + 1, steps.join(", ")));
            if let Some((_, then)) = scn.steps.iter().find(|(k, _)| k == "THEN") {
                n_sc += 1;
                sc.push_str(&format!("- **SC-{n_sc:03}**: {}: {then}\n", scn.name));
            }
        }
        stories.push_str("\n---\n\n");
        fr.push_str(&format!("- **FR-{:03}**: {}\n", i + 1, one_line(&r.text)));
    }
    for (k, br) in s.business_rules.iter().enumerate() {
        fr.push_str(&format!("- **FR-{:03}**: {br}\n", s.requirements.len() + k + 1));
    }
    (stories, fr, sc, n_sc)
}

fn speckit_assumptions(s: &Spec, adrs: &[Adr]) -> String {
    let mut assumptions = String::new();
    for x in &s.scope {
        assumptions.push_str(&format!("- In scope: {x}\n"));
    }
    for x in &s.non_goals {
        assumptions.push_str(&format!("- Out of scope: {x}\n"));
    }
    if !adrs.is_empty() {
        assumptions.push_str(&format!("- Architecture decisions: {} (see research.md)\n", adrs.iter().map(|a| a.id.as_str()).collect::<Vec<_>>().join(", ")));
    }
    assumptions
}

fn speckit_research(s: &Spec, adrs: &[Adr], m: &str) -> String {
    // templates/commands/plan.md, Phase 0: research.md with Decision / Rationale / Alternatives considered.
    let mut r = format!("# Research: {}\n\n{m}\n", s.title);
    for a in adrs {
        r.push_str(&format!(
            "\n## {}: {}\n\n- **Decision**: {}\n- **Rationale**: {}\n- **Alternatives considered**: {}\n- **Source**: `{}`\n",
            a.id,
            a.title,
            a.decision,
            a.context.join("; "),
            if a.alternatives.is_empty() { "none recorded".into() } else { a.alternatives.join("; ") },
            a.path
        ));
    }
    r
}

// ---------------------------------------------------------------- GSD Core 1.24.0

fn gsd(root: &Path, s: &Spec, adrs: &[Adr], phase: Option<u32>, date: &str) -> Plan {
    let mut p = Plan { framework: "gsd".into(), ..Default::default() };
    let (num, nn) = gsd_phase_dir(root, s, phase, &mut p);
    let m = marker(&s.id);
    check_requirements(s, &mut p.errors);
    let mut why = s.why.lines().map(str::trim).filter(|l| !l.is_empty());
    let goal = why.next().unwrap_or_default().to_string();
    let background: Vec<&str> = why.collect();
    if goal.is_empty() {
        p.errors.push("GSD requires `## Goal`: `## Why` is empty".into());
    }
    if s.scope.is_empty() {
        p.errors.push("GSD requires `**In scope:**` in `## Boundaries`: `## Scope` is empty".into());
    }
    let (reqs, criteria) = gsd_requirements(s);
    let constraints = gsd_constraints(s, adrs);
    let out_of_scope = if s.non_goals.is_empty() { "- None listed in the source spec.\n".to_string() } else { bullets(&s.non_goals) };
    let body = format!(
        "# Phase {num}: {title} — Specification\n\n**Created:** {date}\n**Requirements:** {n} locked\n\n{m}\n\n## Goal\n\n{goal}\n\n## Background\n\n{background}\n\n## Requirements\n\n{reqs}\n## Boundaries\n\n**In scope:**\n{scope}\n**Out of scope:**\n{out_of_scope}\n## Constraints\n\n{constraints}\n## Acceptance Criteria\n\n{criteria}\n---\n\n*Phase: {dir}*\n*Spec exported from conclave {id} on {date}*\n",
        title = s.title,
        n = s.requirements.len(),
        background = if background.is_empty() { format!("See conclave {}.", s.id) } else { background.join("\n") },
        scope = bullets(&s.scope),
        dir = p.dir.trim_start_matches(&format!("{GSD_PHASES}/")),
        id = s.id,
    );
    p.files.push(File { path: format!("{}/{nn}-SPEC.md", p.dir), body });
    p
}

const GSD_PHASES: &str = ".planning/phases";

/// Picks the phase number and sets `p.dir`; returns the number and its two-digit form.
fn gsd_phase_dir(root: &Path, s: &Spec, phase: Option<u32>, p: &mut Plan) -> (u64, String) {
    let phases = GSD_PHASES;
    let prev = find_marked(root, phases, "-SPEC.md", &s.id);
    let num = match (phase, &prev) {
        (Some(n), _) => n as u64,
        (None, Some(dir)) => dir.trim_start_matches(&format!("{phases}/")).chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap_or(1),
        (None, None) => highest_prefix(root, phases) + 1,
    };
    let nn = format!("{num:02}");
    // An existing phase directory with that number (from ROADMAP / plan-phase) wins over a new one.
    let existing = std::fs::read_dir(root.join(phases)).ok().and_then(|rd| {
        rd.flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().to_string()).find(|n| n.starts_with(&format!("{nn}-")))
    });
    p.dir = match existing {
        Some(d) => format!("{phases}/{d}"),
        None => format!("{phases}/{nn}-{}", slugify(&s.title)),
    };
    if phase.is_none() && prev.is_none() {
        p.warnings.push(format!("GSD: phase {num} is new; add it to `.planning/ROADMAP.md` or pass `--phase N` to use an existing one"));
    }
    (num, nn)
}

/// Numbered requirements with their acceptance scenarios, and the acceptance-criteria checklist.
fn gsd_requirements(s: &Spec) -> (String, String) {
    let mut reqs = String::new();
    let mut criteria = String::new();
    for (i, r) in s.requirements.iter().enumerate() {
        reqs.push_str(&format!("{}. **{}**: {}\n", i + 1, r.name, one_line(&r.text)));
        for sc in &r.scenarios {
            let steps: Vec<String> = sc.steps.iter().map(|(k, t)| format!("{k} {t}")).collect();
            reqs.push_str(&format!("   - Acceptance: {}: {}\n", sc.name, steps.join("; ")));
            if let Some((_, then)) = sc.steps.iter().find(|(k, _)| k == "THEN") {
                criteria.push_str(&format!("- [ ] {}: {then}\n", sc.name));
            }
        }
    }
    for t in &s.tasks {
        if let Some((_, v)) = t.split_once("verify:") {
            criteria.push_str(&format!("- [ ] {} exits 0\n", v.trim()));
        }
    }
    (reqs, criteria)
}

fn gsd_constraints(s: &Spec, adrs: &[Adr]) -> String {
    let mut constraints = String::new();
    for br in &s.business_rules {
        constraints.push_str(&format!("- {br}\n"));
    }
    for a in adrs {
        for r in &a.rules {
            constraints.push_str(&format!("- {r} ({}, `{}`)\n", a.id, a.path));
        }
    }
    if constraints.is_empty() {
        constraints = "No additional constraints beyond standard project conventions.\n".into();
    }
    constraints
}

/// Translate and validate. `capability` only matters for OpenSpec.
pub fn plan(root: &Path, framework: &str, s: &Spec, adrs: &[Adr], capability: &str, phase: Option<u32>) -> Plan {
    let date = doc::today();
    match framework {
        "openspec" => openspec(root, s, adrs, capability, &date),
        "spec-kit" => spec_kit(root, s, adrs, &date),
        _ => gsd(root, s, adrs, phase, &date),
    }
}

/// Files that block the write: foreign (no marker) always, ours unless `force`.
pub fn conflicts(root: &Path, plan: &Plan, id: &str, force: bool) -> Vec<String> {
    let m = marker(id);
    plan.files
        .iter()
        .filter_map(|f| {
            let cur = std::fs::read_to_string(root.join(&f.path)).ok()?;
            if !cur.contains(&m) {
                Some(format!("{} exists and was not generated by conclave: not overwriting it", f.path))
            } else if !force {
                Some(format!("{} was already exported: use --force to regenerate it", f.path))
            } else {
                None
            }
        })
        .collect()
}

pub fn write(root: &Path, plan: &Plan) -> anyhow::Result<()> {
    for f in &plan.files {
        let p = root.join(&f.path);
        std::fs::create_dir_all(p.parent().unwrap())?;
        std::fs::write(p, &f.body)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: &str = "---\nkind: spec\nid: SPEC-0007\ntype: feature\nstatus: draft\nadrs: [ADR-0001]\n---\n# SPEC-0007: Order list\n\n## Why\nCustomers cannot find their old orders and call support to ask for them.\n\n## Scope\n- Paginated list.\n\n### Non-goals\n- Export to CSV.\n\n## Business rules\n1. BR-1: A customer only sees their own orders.\n\n## Requirements\n### Requirement: Paginated list\nThe system SHALL list orders by cursor.\n\n#### Scenario: Next page\n- **GIVEN** 30 orders\n- **WHEN** they ask for the second page\n- **THEN** they get 10 orders\n\n## Tasks\n1. Endpoint → verify: `npm test`\n\n## Open questions\n- [x] Resolved.\n";
    const ADR: &str = "---\nkind: adr\nid: ADR-0001\nstatus: accepted\nversion: 1.0.0\napplies_to: [\"src/**\"]\n---\n# ADR-0001: Cursor\n\n## Context\n- Fact.\n## Decision\nOpaque cursor.\n## Rules\n- R-0001-1 MUST NOT use offset.\n## Verify\n```bash\n## not a heading\n! grep -rn offset src\n```\n## Alternatives\n- Offset: rejected.\n## Consequences\n- Bad: no page jumps.\n## Out of scope\n- x\n## Open questions\n";

    fn fixture() -> (Spec, Vec<Adr>) {
        (spec_from(&doc::parse("docs/specs/s.md", SPEC)), vec![adr_from(&doc::parse("docs/adr/a.md", ADR))])
    }

    fn tmp() -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("conclave-export-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn export_parses_spec_and_adr() {
        let (s, a) = fixture();
        assert_eq!(s.title, "Order list");
        assert_eq!(s.scope, vec!["Paginated list."]);
        assert_eq!(s.non_goals, vec!["Export to CSV."]);
        assert_eq!(s.business_rules, vec!["BR-1: A customer only sees their own orders."]);
        assert_eq!(s.requirements[0].scenarios[0].steps.len(), 3);
        assert_eq!(s.tasks.len(), 1);
        assert_eq!(a[0].decision, "Opaque cursor.");
        assert_eq!(a[0].alternatives, vec!["Offset: rejected."], "a `##` inside a code fence is not a section");
    }

    #[test]
    fn export_openspec_layout() {
        let (s, a) = fixture();
        let root = tmp();
        let p = plan(&root, "openspec", &s, &a, "orders", None);
        assert!(p.errors.is_empty(), "{:?}", p.errors);
        assert_eq!(p.dir, "openspec/changes/spec-0007-order-list");
        let paths: Vec<&str> = p.files.iter().map(|f| f.path.trim_start_matches(&format!("{}/", p.dir))).collect();
        assert_eq!(paths, vec![".openspec.yaml", "proposal.md", "specs/orders/spec.md", "tasks.md", "design.md"]);
        let spec = &p.files[2].body;
        assert!(spec.contains("## Purpose\n") && spec.contains("## ADDED Requirements") && spec.contains("#### Scenario: Next page\n- **GIVEN**"));
        assert!(p.files[3].body.contains("- [ ] 1.1 Endpoint"));
        // existing capability: no Purpose, listed as modified
        std::fs::create_dir_all(root.join("openspec/specs/orders")).unwrap();
        std::fs::write(root.join("openspec/specs/orders/spec.md"), "x").unwrap();
        let p = plan(&root, "openspec", &s, &a, "orders", None);
        assert!(!p.files[2].body.contains("## Purpose"));
        assert!(p.files[1].body.contains("### Modified Capabilities\n- `orders`"));
    }

    #[test]
    fn export_openspec_rules() {
        let (mut s, a) = fixture();
        s.why = "corto".into();
        s.requirements[0].text = "The system lists orders.".into();
        s.requirements[0].scenarios[0].steps.retain(|(k, _)| k != "THEN");
        let p = plan(&tmp(), "openspec", &s, &a, "Bad Cap", None);
        let all = p.errors.join("\n");
        for needle in ["between 50 and 1000", "SHALL or MUST", "**THEN**", "kebab-case"] {
            assert!(all.contains(needle), "missing `{needle}` in {all}");
        }
    }

    #[test]
    fn export_spec_kit_layout() {
        let (s, a) = fixture();
        let root = tmp();
        std::fs::create_dir_all(root.join("specs/004-algo")).unwrap();
        let p = plan(&root, "spec-kit", &s, &a, "", None);
        assert!(p.errors.is_empty(), "{:?}", p.errors);
        assert_eq!(p.dir, "specs/005-order-list");
        let spec = &p.files[0].body;
        for h in ["## User Scenarios & Testing *(mandatory)*", "## Requirements *(mandatory)*", "## Success Criteria *(mandatory)*", "**FR-001**", "**FR-002**: BR-1", "**SC-001**", "1. **Given** 30 orders, **When** they ask for the second page, **Then** they get 10 orders"] {
            assert!(spec.contains(h), "missing {h}");
        }
        assert!(p.files[1].body.contains("- [ ] T001 Endpoint"));
        assert!(p.files[2].body.contains("- **Decision**: Opaque cursor."));
        // a second export finds the first one through the marker
        write(&root, &p).unwrap();
        assert_eq!(plan(&root, "spec-kit", &s, &a, "", None).dir, "specs/005-order-list");
    }

    #[test]
    fn export_gsd_layout() {
        let (s, a) = fixture();
        let root = tmp();
        std::fs::create_dir_all(root.join(".planning/phases/03-orders")).unwrap();
        let p = plan(&root, "gsd", &s, &a, "", Some(3));
        assert!(p.errors.is_empty(), "{:?}", p.errors);
        assert_eq!(p.files[0].path, ".planning/phases/03-orders/03-SPEC.md");
        let b = &p.files[0].body;
        for h in ["## Goal", "## Requirements", "## Boundaries", "**Out of scope:**\n- Export to CSV.", "## Constraints", "R-0001-1 MUST NOT use offset. (ADR-0001", "## Acceptance Criteria", "- [ ] Next page: they get 10 orders", "- [ ] `npm test` exits 0"] {
            assert!(b.contains(h), "missing {h}");
        }
        let p = plan(&root, "gsd", &s, &a, "", None);
        assert_eq!(p.dir, ".planning/phases/04-order-list");
        assert!(!p.warnings.is_empty());
    }

    #[test]
    fn export_never_overwrites_foreign_files() {
        let (s, a) = fixture();
        let root = tmp();
        let p = plan(&root, "gsd", &s, &a, "", Some(1));
        assert!(conflicts(&root, &p, &s.id, false).is_empty());
        write(&root, &p).unwrap();
        assert!(conflicts(&root, &p, &s.id, false)[0].contains("--force"));
        assert!(conflicts(&root, &p, &s.id, true).is_empty());
        std::fs::write(root.join(&p.files[0].path), "mine").unwrap();
        assert!(conflicts(&root, &p, &s.id, true)[0].contains("not generated by conclave"));
    }
}
