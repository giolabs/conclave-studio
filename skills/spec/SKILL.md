---
name: spec
description: Draft a feature or bug spec with business rules, requirements and scenarios, refined with the user until no grey zones are left. Use with "/conclave-sdd:spec", "write the spec", "spec out this feature", "document this bug" (also in Spanish: "armá la spec", "documentá este bug").
argument-hint: "[feature or bug]"
---

# Spec in short rounds

A spec describes ONE change (feature or bug). The architecture decision goes in an ADR, not here.
If an undecided decision shows up along the way, stop and propose `/conclave-sdd:adr` for that decision.
Talk to the user in their language; write the document's prose in the config's `lang`.

## 0. Context
- `conclave --json search "<terms>"` and `conclave --json status`: accepted ADRs that apply, similar specs.
- For a bug: reproduce it or find where it lives (file, function, the commit that introduced it with `git log -S`). Without a reproduction, that is the first open question.

## 1. Draft
- `conclave --json new spec "<title>" --type feature|bug` and fill in the file.
- Why: the business problem in 2 or 3 lines (bug: what the user sees).
- Explicit Scope and Non-goals.
- Numbered business rules (BR-1, BR-2) in domain language. Ask a lot here: it is what the agent knows least.
- Requirements: English headings exactly as they are (`### Requirement:`, `#### Scenario:`, GIVEN/WHEN/THEN), because OpenSpec and Spec Kit parse them. The prose follows the config's language.
- Tasks: small, ordered, each one with `→ verify: <command>`.
- `adrs:` in the frontmatter with the ADRs it follows. If a task breaks an ADR rule (`conclave context`), that is an error, not a detail.
- Whatever you assume goes with `[?]`.
- Every open question carries its options below it, in this exact format (the TUI reads them and the user picks one with a key):
  ```
  - [ ] Question?
    - a) Option ★
    - b) Another option
  ```
  `★` marks your recommendation (only one). After choosing, the question becomes `- [x] Question? → a) Option`: read it that way in the next round.

## 2. Rounds
1. `conclave --json lint <file>`.
2. At most 3 multiple-choice questions per round, prioritizing business rules and scope. Recommend an option.
3. Apply, repeat until `conclave lint --strict <file>` passes.

## 3. Wrap-up
"Ready to move to ready. In your terminal: `conclave accept SPEC-NNNN`." Do not implement in this step unless asked.
If the repo uses OpenSpec, Spec Kit or GSD (`framework` in `.conclave/config.toml`), offer `conclave --json export SPEC-NNNN --dry-run` and, if it is ok, the real export.
