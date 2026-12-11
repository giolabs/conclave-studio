# Conclave Studio

Conclave Studio: a macOS desktop app (`studio/`) and the `conclave` Rust CLI + Claude Code plugin (plugin id `conclave@giolabs`) for ADRs and specs with no grey zones.

- Decisions: `docs/adr/`. Before touching `src/`, `bin/`, `skills/` or `hooks/`, run `conclave context <files>` and follow the rules.
- MVP scope: `docs/specs/SPEC-0001-conclave-sdd-mvp.md`.
- Verify a change: `cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && bash scripts/e2e.sh && bash scripts/install-test.sh && conclave check --all`.
- Everything in the repo is in English: code, comments, CLI messages, docs, commits and PRs. Spanish is only a supported document language (`lang = "es"` templates), and it must keep working.
- Template headings stay in English (OpenSpec/Spec Kit parse them).
- No network dependencies in the binary (ADR-0001, R-0001-4).

## Code quality (sloplens)

- Never catch an error just to ignore it or log it and move on; propagate it with context or handle it explicitly. (SL010)
- Keep functions under 60 lines; extract named steps. (SL053)
