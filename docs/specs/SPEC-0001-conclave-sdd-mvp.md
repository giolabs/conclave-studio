---
kind: spec
id: SPEC-0001
type: feature           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: 2026-12-10
adrs: [ADR-0001]
---
# SPEC-0001: conclave-sdd MVP

## Why
Engineers who work with agents do not understand the ADRs and specs that /team-leader-flow generates: they are long, mix audiences and leave grey zones. They need short, versionable and verifiable documents, refined together with the agent.

## Scope
- `conclave` binary: init, scan, search, new, lint, accept, check, context, status, learn.
- `conclave-sdd` Claude Code plugin: skills init, adr, spec, sprint, check; a session start hook; a wrapper in `bin/`.
- Local memory as a binary tree (`.conclave/memory.idx`), outside git.
- ADR, spec (feature or bug) and sprint templates, in English or Spanish.

### Non-goals
- Dashboard TUI with ratatui (in this version `status` prints a table).
- Exporting to OpenSpec / Spec Kit / GSD and running their validators.
- Windows, Cursor and Codex.

## Business rules
1. BR-1: Only a person can move a document to its final status, and only when it has no grey zones.
2. BR-2: An accepted ADR stays at version 1.0.0 and is not edited; a change of decision is a new ADR with `supersedes`.
3. BR-3: Every agent assumption is marked with `[?]`; every doubt goes in `## Open questions`.
4. BR-4: The memory never leaves the machine and can always be regenerated from the markdown files.
5. BR-5: Document headings stay in English; the prose follows the config's language.

## Requirements
### Requirement: Grey zones block final status
The system SHALL refuse to move a document to its final status while it has open questions or `[?]` markers.

#### Scenario: ADR with an open question
- **GIVEN** a `proposed` ADR with an unchecked question
- **WHEN** a person runs `conclave accept ADR-0001`
- **THEN** the command exits with code 1 and lists the question with its line number

#### Scenario: Agent tries to accept
- **GIVEN** an ADR with no grey zones
- **WHEN** `conclave accept ADR-0001` runs without an interactive terminal
- **THEN** the command exits with an error and the file does not change

### Requirement: Verify commands enforce rules
The system SHALL run every command under `## Verify` of accepted ADRs and fail when one exits non-zero.

#### Scenario: Rule violated
- **GIVEN** an accepted ADR with `! grep -rn "offset" src/api`
- **WHEN** someone adds `offset` in `src/api` and runs `conclave check`
- **THEN** the command exits with code 1 and shows the line that breaks the rule

### Requirement: Scoped context
The system SHALL list the non-superseded ADRs whose `applies_to` globs match given files, with their rules.

#### Scenario: File governed by an ADR
- **GIVEN** an ADR with `applies_to: ["src/api/**"]`
- **WHEN** `conclave context src/api/orders.ts` runs
- **THEN** that ADR shows up with its rules

## Tasks
1. Markdown parser, templates, lint and memory → verify: `cargo test`
2. CLI with `--json` in every command → verify: `cargo build --release`
3. Plugin (manifest, skills, hook, wrapper) → verify: `claude plugin validate .`
4. End-to-end test in a throwaway repo (init, new, lint, accept with and without a TTY, check, context) → verify: `bash scripts/e2e.sh`
5. Release workflow with binaries for macOS and Linux → verify: tag `v0.1.0` publishes 4 `.tar.gz` files

## Open questions
- [ ] Which test repo do we use to take a real feature end to end? (answer: "a testing repo"; which one is still missing)
