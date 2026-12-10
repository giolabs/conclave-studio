---
name: adr
description: Draft an ADR (architecture decision) together with the user, in short rounds and with no grey zones. Use with "/conclave-sdd:adr", "write an ADR", "decide between X and Y", "what do we use for X and why?" (also in Spanish: "generá un ADR", "decidí entre X e Y").
argument-hint: "[question or decision]"
---

# ADR in short rounds

An ADR records ONE decision. Short (under 80 lines), verifiable rules, nothing made up.
You propose; the user decides. Never change `status` to `accepted`: a person does that with `conclave accept` in their terminal.
Talk to the user in their language; write the document's prose in the config's `lang`.

## 0. Context (no questions yet)
- If `.conclave/config.toml` does not exist, follow the `init` skill first.
- `conclave --json search "<decision terms>"` to see related ADRs, specs and docs. Read the top hits.
- If the decision touches specific files: `conclave --json context <files>` to see which ADRs already apply and their rules.
- Read `CLAUDE.md` and `.claude/rules` if they exist. A rule there that contradicts the proposal is a finding, not a detail.

## 1. Research (sources from `sources` in the config)
- `docs`: official documentation for the version in the lockfile (Context7 or the official website). Note the URL and version.
- `repo`: count real usages (`grep -rn`), read the lockfile, check `git log -S "<term>"` for reverted attempts.
- `github` / `tracker`: related issues or tickets, if there is a connector.
- At least two real options plus "do nothing". Reject by evidence, not by taste.

## 2. Draft
- `conclave --json new adr "<title naming the problem and the solution>"` and fill in the file it returns.
- Every fact in Context carries its source. Whatever you could not verify is marked with `[?]`.
- Rules: one per line, `R-NNNN-k MUST / MUST NOT / SHOULD`, each one checkable.
- Verify: commands that exit 0 when the rules hold (e.g. `! grep -rn "offset" src/api`). Test them before writing them.
- `applies_to`: the smallest globs that cover the decision.
- Out of scope: what someone might assume and this ADR does not decide.
- Every open question carries its options below it, in this exact format (the TUI reads them and the user picks one with a key):
  ```
  - [ ] Question?
    - a) Option ★
    - b) Another option
  ```
  `★` marks your recommendation (only one). After choosing, the question becomes `- [x] Question? → a) Option`: read it that way in the next round.

## 3. Rounds
1. `conclave --json lint <file>` → list of grey zones with line numbers.
2. Show the user the summary (Decision + Rules) and ask at most 3 multiple-choice questions about the `[?]` that matter most. Recommend an option in each one and say why.
3. Apply the answers, remove the resolved `[?]`, bump `version` (0.x.y) if something substantial changed.
4. Repeat until `conclave lint --strict <file>` passes.

## 4. Wrap-up
Tell them: "It is ready to accept. In your terminal: `conclave accept ADR-NNNN` (or the `a` key in `conclave tui`)". If something is left unresolved, list it; do not hide it.
