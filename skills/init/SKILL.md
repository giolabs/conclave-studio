---
name: init
description: Set up conclave in the current repo (detect stack, SDD framework and CLAUDE.md, build the local memory). Use when the user says "/conclave-sdd:init", "set up conclave" (also in Spanish: "configurá conclave"), or when another conclave command fails because .conclave/config.toml is missing.
---

# Set up conclave

1. Run `conclave --json init --yes` (without an interactive terminal there is no wizard).
   - If it answers that a config already exists, show `.conclave/config.toml` and ask whether to redo it (`--force`). Do not redo it without a yes.
2. Show the user what was detected in a short table: framework, stack, harness (`CLAUDE.md`, `.claude/rules`), ADR/spec/sprint folders, language, sources.
3. Ask with AskUserQuestion, in ONE batch, only what could not be detected or is worth confirming:
   - prose language (en / es), mode (solo / team), doc folders (default or the SDD framework's), research sources.
4. If something changes, edit `.conclave/config.toml` by hand (it is plain TOML) and run `conclave scan`.
5. Close by telling them that in their terminal they can run `conclave init` (wizard), `conclave learn` (tutorial) and `conclave tui` in a side pane (live dashboard where they resolve grey zones).

Do not create ADRs or specs in this step.
