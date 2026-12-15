---
kind: spec
id: SPEC-0004
type: feature           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: 2026-12-10
adrs: [ADR-0001, ADR-0003]
---
# SPEC-0004: Conclave Studio v0.2 MVP

## Why
The conclave CLI and plugin help one person and one agent write ADRs and specs. Once several agents work at the same time (one plans, one writes the ADR, others write code), the PO loses track of who has what, what is blocked and what is waiting on them. Studio puts that team on one screen. The PO decides, and the bots do the rest.

## Scope
- The macOS release app uses Electron with the existing Rust backend from v0.2.0. Studio opens one repo at a time. The sidebar lists the repos opened before, to switch between them or add another. Light and dark themes, accent `#FF8912`, following `conclave-studio.pen`.
- Screens: Team board, Handoff flow, Decision inbox, Document detail, Bot detail. A setup screen replaces the design's Sign in (ADR-0003, question 3).
- Team: the PO (human) plus six bots: PM, Tech Lead, Backend, Frontend, Designer and QA. Each bot has a role, instructions, tool policy, runtime (Claude Code or Codex) and model.
- New document kind `idea` (`docs/ideas/IDEA-NNNN`), with template and lint. Tasks are the `## Tasks` items of a spec, shown as `SPEC-NNNN · Tn`.
- Fixed pipeline: idea → (PM) → ADR → (TL, PO accepts) → spec → (TL, PO marks ready) → tasks → (BE/FE/DS) → code and PR → (QA) → review → (PO) → done.
- Live activity feed, bot status (Idle, Thinking, Working, Blocked, Waiting for PO), handoff log, and per-run history.
- Decision inbox: grey zones answered by choosing an option, accept and request changes, and approvals for "Asks you" actions.
- Document detail: rendered view, source view and diff between versions. Runs the ADR's Verify commands (`conclave check`).
- Composer ("Tell the team what to do next…"): free text goes to the PM bot, which turns it into an idea.
- Pause and resume one bot or all of them.
- Live animations of the process, driven by bot events: bot activity, cards moving between stages, handoff edges, streamed text and items waiting for the PO.

### Non-goals
- Windows and Linux.
- Several repos open at the same time, and teams with more than one human.
- Following agent sessions started outside Studio, for example in the PO's terminal.
- Merging PRs from Studio without the PO. Studio links to the PR.
- Editing the `.pen` design, or design-to-code generation for the Designer bot beyond what its runtime already does.
- Sprint planning screens (the "Sprints" nav item opens the existing sprint docs, read only).

## Business rules
1. BR-1: Bots propose, only the PO accepts. Accepting an ADR or marking a spec ready needs a click and a native confirmation (R-0003-5). Every bot runs with `conclave accept` denied.
2. BR-2: Markdown in the repo is the source of truth. The board is computed from document status, git branches and Studio's event log, never stored on its own.
3. BR-3: A document with grey zones can't move forward. Answering a grey zone in the inbox writes the answer into the file in the TUI format (`- [x] Question? → b) ...`), so the bot reads it in its next turn.
4. BR-4: Bots that write code work in their own worktree and branch (R-0003-7). One task, one branch, one PR.
5. BR-5: Every handoff names who sends it, who receives it, the artifact, and the state. It is appended to `.conclave/studio/events.jsonl`.
6. BR-6: A bot whose run fails or exits shows as Blocked, with the last error. Studio never restarts a run silently.

## Requirements
### Requirement: Run a bot on either runtime
The system SHALL start a bot run on the runtime set for that bot (Claude Code or Codex) and show its events in the activity feed while it runs.

#### Scenario: Backend bot on Codex
- **GIVEN** the Backend bot set to Codex and a ready task `SPEC-0003` task 2
- **WHEN** the PO hands the task to the Backend bot
- **THEN** Studio creates a worktree on branch `bot/backend/SPEC-0003-t2`, starts `codex app-server`, and the feed shows the bot's commands and file changes as they happen

#### Scenario: Runtime not installed
- **GIVEN** a bot set to Claude Code and no `claude` on the PATH
- **WHEN** the PO starts that bot
- **THEN** the bot shows Blocked with "claude CLI not found", and the PO can open setup instructions

### Requirement: Only the PO accepts
The system SHALL refuse to accept an ADR, or mark a spec ready, unless the PO confirms in a native dialog and the document has no grey zones.

#### Scenario: Accept from the inbox
- **GIVEN** ADR-0005 `proposed` with every open question answered
- **WHEN** the PO clicks "Accept ADR-0005" and confirms
- **THEN** the file has `status: accepted` and `version: 1.0.0`, and the Tech Lead bot gets a handoff to write the spec

#### Scenario: A bot tries to accept
- **GIVEN** a running Tech Lead bot
- **WHEN** it runs `conclave accept ADR-0005`
- **THEN** the call is denied and the feed records a `permission_denied` event

### Requirement: Grey zones become inbox decisions
The system SHALL list every open question of a `proposed` ADR or `draft` spec in the Decision inbox, with its options and the recommended one marked.

#### Scenario: PO picks a non-recommended option
- **GIVEN** ADR-0005 with GZ-2 recommending a)
- **WHEN** the PO picks c) and adds a note
- **THEN** the question line becomes `- [x] ... → c) ...`, and the Tech Lead bot gets the note in its next turn

### Requirement: Live board
The system SHALL update the board and bot status within about one second of a document change or a runtime event.

#### Scenario: A bot edits a spec
- **GIVEN** the board open
- **WHEN** the PM bot resolves a `[?]` in SPEC-0004
- **THEN** the card's grey-zone count goes down without a reload

### Requirement: Animate the live process
The system SHALL animate the UI from live `BotEvent`s (R-0003-4): the bot's avatar shows its state and current action (for example "editing auth.rs" or "running tests"), a card slides to its new column when its stage changes, the handoff edge animates in the flow graph, the feed streams agent text as it is written, and items waiting for the PO pulse in the accent color `#FF8912`. Animations SHALL follow macOS Reduce Motion.

#### Scenario: A handoff happens while the PO watches
- **GIVEN** the Handoff flow screen open and the Tech Lead bot finishing ADR-0005
- **WHEN** the bot hands ADR-0005 to the PO
- **THEN** the TL → PO edge animates, the ADR-0005 card slides to "Waiting for PO", and its inbox item pulses in `#FF8912`

#### Scenario: Reduce Motion is on
- **GIVEN** macOS "Reduce motion" turned on
- **WHEN** the same handoff happens
- **THEN** the card and the edge change state with no movement or pulse, and the feed shows the text when it is complete

## Tasks
1. Split the crate into `src/lib.rs` and `src/main.rs`, with no change in CLI behavior → verify: `cargo test && bash scripts/e2e.sh`
2. `idea` kind in the core: template (en and es), `conclave new idea`, lint → verify: `cargo test idea`
3. `conclave check <ID>` runs the Verify commands of one ADR → verify: `bash scripts/e2e.sh`
4. `BotEvent` type and Claude stream-json adapter, tested against recorded fixtures → verify: `cargo test -p conclave-studio claude_adapter`
5. Codex app-server adapter (types generated with `codex app-server generate-json-schema`, pinned version), tested against recorded fixtures → verify: `cargo test -p conclave-studio codex_adapter`
6. Pipeline state machine and handoff log → verify: `cargo test -p conclave-studio pipeline`
7. Desktop shell with design tokens from the `.pen` file, Team Board and Activity. The initial Tauri shell was replaced by Electron for v0.2.0 → verify: `cd studio && npm test && npm run electron:test`
8. Decision inbox, Document detail and the native accept dialog → verify: `cd studio && npm test`
9. Live animations driven by `BotEvent`, with a Reduce Motion fallback, tested against a recorded event replay → verify: `cd studio && npm test -- animations`
10. Bot detail, team settings and worktree manager → verify: `cargo test -p conclave-studio worktree`
11. Permission bridge for Claude Code runs: `--permission-prompt-tool` served by Studio's executable as an MCP server, asking Studio over a Unix socket under `.conclave/studio/` (R-0003-8), with approvals in the Decision inbox and Bot detail (PO decision, 2026-12-10) → verify: `cargo test -p conclave-studio bridge`
12. Signed and notarized `.dmg` from the release workflow → verify: `spctl -a -vv "Conclave Studio.app"`

## Open questions
- [x] 1. Which artifacts does the board show? The design uses IDEA, EP (epic) and US (user story) ids that conclave doesn't have → a) Add one new kind, `idea` (`docs/ideas/IDEA-NNNN`). Tasks stay as `## Tasks` items in a spec (shown as `SPEC-0003 · T2`). No epics in v0.2 (PO decision, 2026-12-10)
- [x] 2. Who routes work between bots? → a) Studio, with a fixed state machine driven by document status. Bots never choose who goes next (PO decision, 2026-12-10)
- [x] 3. Where are bot definitions stored? → a) `.conclave/team/<role>.md` (role, instructions, tools, runtime, model), committed. Studio renders it into `--agents` for Claude and into the thread instructions for Codex (PO decision, 2026-12-10)
- [x] 4. Which runtime does each bot use by default? → a) Claude Code for all six. The PO can switch any bot to Codex in Bot detail (PO decision, 2026-12-10)
- [x] 5. How is the app distributed? → a) Signed and notarized `.dmg` on GitHub Releases. Needs an Apple Developer ID ($99/year) (PO decision, 2026-12-10)
- [x] 6. The design calls `conclave verify ADR-0005`, but the CLI command is `conclave check` → a) Update the design to `conclave check ADR-0005` and add an id filter to `check` (PO decision, 2026-12-10)
