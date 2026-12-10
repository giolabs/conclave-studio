---
kind: adr
id: ADR-0001
status: proposed        # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 0.1.0          # semver while proposed; accepting sets 1.0.0 and freezes it
date: 2026-12-10
deciders: [lucasgio]
applies_to: ["src/**", "bin/**", "skills/**", "hooks/**"]
supersedes: []
specs: [SPEC-0001]
---
# ADR-0001: A Rust binary with JSON output, orchestrated by skills; the TUI lives outside Claude

## Context
- Claude Code runs commands without an interactive terminal, so a TUI cannot run inside a session (verified: `conclave accept` without a TTY exits with an error).
- Plugins put whatever is in `bin/` on the Bash tool's PATH (https://code.claude.com/docs/en/plugins-reference, checked 2026-12-10).
- The user chose Claude Code as the center of the experience and the TUI for setup, tutorials and the dashboard (questionnaire, 2026-12-09).

## Decision
A single `conclave` binary does everything deterministic (scanning, memory, templates, lint, verify) and answers in JSON with `--json`; the plugin's skills tell Claude when to call it. Interactive screens only run when there is a terminal.

## Rules
- R-0001-1 MUST support `--json` in every subcommand.
- R-0001-2 MUST NOT ask for interactive input when there is no TTY or `--json` was passed.
- R-0001-3 MUST NOT move a document to a final status (`accepted`, `ready`, `active`) without a TTY: a person does that.
- R-0001-4 MUST NOT make network requests from the binary; Claude does the research with its own tools.
- R-0001-5 SHOULD keep every `SKILL.md` under 80 lines.

## Verify
```bash
cargo test --quiet
! grep -rnE "reqwest|ureq|hyper|TcpStream" src
for f in skills/*/SKILL.md; do [ "$(wc -l < "$f")" -lt 80 ] || exit 1; done
```

## Alternatives
- MCP server in Rust: rejected for the MVP; it adds surface and the TUI would still be separate. It can be added later as a mode of the same binary.
- Markdown-only skills, no binary: rejected; lint, memory and the acceptance lock have to be deterministic.
- TUI as the center: rejected by the user.

## Consequences
- Good: a single Rust piece, testable without Claude, with two interfaces (JSON and terminal).
- Good: the acceptance lock does not depend on the model obeying.
- Bad: claude.ai and Cowork do not install plugins with `bin/`; the plugin is only for the Claude Code CLI and desktop.
- Bad: binaries have to be distributed per operating system.

## Out of scope
- How the binary is distributed (releases, install script): covered by SPEC-0001.
- Exporting to the native OpenSpec / Spec Kit formats.

## Open questions
- [x] Center on Claude Code or on the TUI? Claude Code (questionnaire 1.1).
