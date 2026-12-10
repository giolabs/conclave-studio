---
name: check
description: Review the current change against the rules of the ADRs that apply and run their Verify commands. Use with "/conclave-sdd:check", "check that it follows the ADRs" (also in Spanish: "revisá que respete los ADR"), before opening a PR, or after implementing a spec.
---

# Check against ADRs

1. Touched files: `git diff --name-only HEAD` (plus `git diff --name-only --cached`). If there are no changes, use the files the user names.
2. `conclave --json context <files>`: ADRs that govern those files and their rules.
3. Read the diff and check every MUST / MUST NOT rule against it. Cite the rule by its ID (R-NNNN-k) and the diff line.
4. `conclave --json check`: runs the Verify commands of accepted ADRs (`conclave --json check ADR-NNNN` for one ADR, any status). A failing command is a violation, with its output.
5. Report in a table: rule, status (complies / violates / does not apply), evidence. With no violations, say so in one line.
6. Do not fix anything unless asked. If the user wants to change a rule, that is a new ADR that supersedes the previous one.
