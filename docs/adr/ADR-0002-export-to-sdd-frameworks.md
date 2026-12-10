---
kind: adr
id: ADR-0002
status: proposed        # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 0.1.0          # semver while proposed; accepting sets 1.0.0 and freezes it
date: 2026-12-10
deciders: [lucasgio]
applies_to: ["src/export.rs"]
supersedes: []
specs: [SPEC-0002]
---
# ADR-0002: The conclave format is the source; OpenSpec, Spec Kit and GSD files are generated

## Context
- The user chose an own format with OpenSpec headings plus export/validate for the detected framework (questionnaire, 2026-12-09).
- OpenSpec 2.3.0 stores each change in `openspec/changes/<id>/` (proposal, tasks, design, `specs/<capability>/spec.md` with `## ADDED Requirements`) and its validator requires SHALL/MUST, one scenario per requirement and a `## Why` of 50 to 1000 characters (`@fission-ai/openspec@2.3.0`, `schemas/spec-driven/schema.yaml` and `dist/core/validation/constants.js`).
- Spec Kit 1.5.0 uses `specs/NNN-slug/spec.md` with the mandatory sections User Scenarios & Testing, Requirements and Success Criteria, and ships no spec validator (`specify-cli==1.5.0`, `templates/spec-template.md`).
- GSD Core 1.24.0 reads `.planning/phases/NN-slug/NN-SPEC.md` and takes Goal, Boundaries, Constraints and Acceptance Criteria as closed requirements (`@opengsd/gsd-core@1.24.0`, `gsd-core/templates/spec.md`, `workflows/discuss-phase.md`).
- None of the three has ADRs: OpenSpec has `design.md`, Spec Kit `research.md` (Decision / Rationale / Alternatives considered) and GSD `Constraints` in the phase spec.

## Decision
`conclave export SPEC-NNNN` translates a spec with no grey zones (and the ADRs in its `adrs:`) into the repo framework's format, validates the result against that framework's documented rules and only then writes. ADRs travel as `design.md` (OpenSpec), `research.md` (Spec Kit) or `## Constraints` (GSD).

## Rules
- R-0002-1 MUST NOT export a spec, or an ADR it references, with lint errors or grey zones.
- R-0002-2 MUST NOT write any file if the framework validation fails: everything or nothing is written.
- R-0002-3 MUST mark every generated file with the HTML comment `conclave: SPEC-NNNN` and MUST NOT overwrite a file without that marker.
- R-0002-4 MUST require `--force` to overwrite a previous export.
- R-0002-5 MUST NOT invoke the frameworks' CLIs or the network from the binary.

## Verify
```bash
cargo test --quiet export
! grep -nE "Command::new|reqwest|ureq|TcpStream" src/export.rs
```

## Alternatives
- Write directly in each framework's format: rejected; we would lose the grey-zone lock and ADRs with verifiable rules.
- Call `openspec validate` from the binary: rejected for now; it adds a runtime Node dependency. The user can run it afterwards.
- Do nothing: rejected; the user asked for export/validate per framework.

## Consequences
- Good: a repo with OpenSpec, Spec Kit or GSD gets files its tool already understands, without losing the source in `docs/specs`.
- Bad: the translation is lossy (Spec Kit asks for priorities and success criteria the spec does not have; they are derived from the order of the requirements and the scenarios' THEN steps).
- Bad: if a framework changes its format, `src/export.rs` has to be updated; the verified versions are pinned above.

## Out of scope
- Importing from OpenSpec, Spec Kit or GSD into conclave.
- Exporting sprints, or standalone ADRs without a spec that references them.
- Editing GSD's `ROADMAP.md` or OpenSpec's `config.yaml`.

## Open questions
- [x] Which package is "GSD Core"? `@opengsd/gsd-core` (repo open-gsd/gsd-core).
