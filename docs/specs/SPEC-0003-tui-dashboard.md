---
kind: spec
id: SPEC-0003
type: feature           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: 2026-12-10
adrs: [ADR-0001]
---
# SPEC-0003: Live TUI dashboard (`conclave tui`)

## Why
Claude Code cannot host a TUI (ADR-0001), and `conclave status` is a static snapshot. People working with the agent want to see, in a pane next to it, how ADRs and specs are progressing, and resolve grey zones without going back to the chat.

## Scope
- `conclave tui` subcommand with ratatui: dashboard, grey-zone view and init wizard.
- Automatic reload when any markdown file or the config changes, no matter who changed it.
- Resolve open questions by choosing an option, confirm `[?]` assumptions, open the doc in `$EDITOR` and accept after confirmation.
- Fixed option format under `## Open questions`, written by the `adr` and `spec` skills.

### Non-goals
- Memory and tutorial views inside the TUI (they stay in `conclave search` and `conclave learn`).
- Creating documents from the TUI: Claude does that with the skills.
- Local time in the status bar: it is shown in UTC to avoid adding a time zone database.

## Business rules
1. BR-1: The markdown files are the source of truth. The TUI keeps no state of its own: every action edits the file and reloads.
2. BR-2: Accepting from the TUI follows the same rules as `conclave accept`: interactive terminal, no grey zones and explicit confirmation.
3. BR-3: Choosing an option checks the question and leaves the answer on the same line (`→ a) ...`), so the agent reads it in the next round.

## Requirements
### Requirement: Live dashboard
The system SHALL reload documents within about one second after any markdown file or the config changes on disk.

#### Scenario: Claude edits a spec while the TUI is open
- **GIVEN** `conclave tui` open in another pane
- **WHEN** Claude checks an open question in a spec
- **THEN** the grey-zone counter goes down without pressing any key

### Requirement: Resolve grey zones by choosing
The system SHALL let a person resolve an open question by picking one of the options listed under it.

#### Scenario: Pick the recommended option
- **GIVEN** a question `- [ ] FIFO or standard?` with options `a)` and `b)` under it
- **WHEN** the person chooses `b` in the grey-zone view
- **THEN** the line becomes `- [x] FIFO or standard? → b) ...` and the options are removed from the file

### Requirement: No TTY, no TUI
The system SHALL exit with an error when `conclave tui` runs without an interactive terminal or with `--json`.

#### Scenario: The agent runs it
- **GIVEN** the Claude Code Bash tool, without a TTY
- **WHEN** `conclave tui` runs
- **THEN** it exits with code 2 and a message saying to open it in another pane

## Tasks
1. Question options: parsing and editing → verify: `cargo test tui::grey`
2. App, views and wizard on ratatui with TestBackend → verify: `cargo test tui::tests`
3. Subcommand and TTY guard → verify: `bash scripts/e2e.sh`
4. Skills and README with the option format → verify: `for f in skills/*/SKILL.md; do [ "$(wc -l < "$f")" -lt 80 ] || exit 1; done`

## Open questions
