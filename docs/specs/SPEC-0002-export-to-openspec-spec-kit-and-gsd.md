---
kind: spec
id: SPEC-0002
type: feature           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: 2026-12-10
adrs: [ADR-0001, ADR-0002]
capability: sdd-export
---
# SPEC-0002: Export to OpenSpec, Spec Kit and GSD

## Why
Teams that already use OpenSpec, Spec Kit or GSD will not maintain two sets of documents. They need the spec refined with conclave to reach their tool in the format that tool reads, without losing the grey-zone lock.

## Scope
- `conclave export <SPEC-ID>` command with `--to`, `--dry-run`, `--force` and `--phase`.
- Validation of the result against the documented rules of OpenSpec 2.3.0, Spec Kit 1.5.0 and GSD Core 1.24.0.

### Non-goals
- Importing from those frameworks.
- Running their CLIs from the binary.

## Business rules
1. BR-1: Only a spec with no lint errors or grey zones is exported, and the same goes for every ADR it references.
2. BR-2: The source of truth stays in `docs/specs`; exported files are regenerated.
3. BR-3: A file that conclave did not generate is never overwritten.

## Requirements
### Requirement: Export to the detected framework
The system SHALL write the spec in the native layout of the repo's SDD framework, or of the one given with `--to`.

#### Scenario: OpenSpec repo
- **GIVEN** a repo with `openspec/` and a spec with no grey zones
- **WHEN** `conclave export SPEC-0001` runs
- **THEN** `proposal.md`, `tasks.md`, `.openspec.yaml` and `specs/<capability>/spec.md` appear in `openspec/changes/spec-0001-<slug>/`

### Requirement: Refuse grey zones
The system SHALL refuse to export a spec, or a spec whose ADRs, still have open questions or `[?]` markers.

#### Scenario: Spec with an open question
- **GIVEN** a spec with an unchecked question
- **WHEN** `conclave export SPEC-0001` runs
- **THEN** the command exits with code 1, lists the question and writes no files

### Requirement: Never overwrite foreign files
The system MUST NOT overwrite a file that lacks the conclave marker, and SHALL require `--force` to overwrite a previous export.

#### Scenario: Second export without force
- **GIVEN** a spec that was already exported
- **WHEN** `conclave export SPEC-0001` runs again
- **THEN** the command exits with code 1 and suggests `--force`

## Tasks
1. `src/export.rs` module with translation and validation per framework → verify: `cargo test export`
2. `export` subcommand with `--json` → verify: `bash scripts/e2e.sh`
3. Validate the OpenSpec output with its real CLI → verify: `npx -y @fission-ai/openspec@2.3.0 validate --all --strict`

## Open questions
- [x] What to do with ADRs, if no framework has them? They go to `design.md`, `research.md` or `## Constraints` (ADR-0002).
