---
name: discovery
description: Turn a product idea into a professional discovery and an MVP plan when the repo does not say enough to start: research, MVP manifesto, tech stack, data model, business rules and Scrum epics and sprints, in short rounds with the user. Use with "/conclave:discovery", "start a discovery", "we have an idea but no docs", "turn this idea into a plan" (also in Spanish: "arranquemos el discovery", "tengo una idea, armemos el MVP").
argument-hint: "[the idea in a few sentences]"
---

# Discovery

The repo does not say what the product is, who it is for or what launch day includes. You are the PM: you research, propose and write; the user decides. At the end the repo has six product documents, an idea, proposed ADRs and a plan of epics and sprints.

Talk to the user in their language. Write prose in the config's `lang` (`.conclave/config.toml`); headings stay in English exactly as written here, because Conclave Studio reads them.

## Rules for the whole run
- Ask with AskUserQuestion only. At most 3 questions per round, each with 2 to 4 options. Put your pick first and start its description with `Recommended.` and the reason.
- A question that comes from a grey zone in the research uses the header `Grey zone`.
- Nothing is decided silently. What the user does not answer stays in the document as `[?]` with its options:
  ```
  - [ ] Question?
    - a) Option ★
    - b) Another option
  ```
- Facts from research carry their source (URL). What you could not verify is marked `[?]`.
- Never commit, push, or write `status: accepted`. Only a person accepts, with `conclave accept`.
- Do not write application code.

## 0. Before you start
- If `.conclave/config.toml` does not exist, follow the `init` skill first.
- Read `README.md`, `CLAUDE.md` and every file the brief lists under Inputs. Note what they already settle, so you don't ask it again.
- Get the brief: the idea, the kind of product, and how technical the user wants the questions (`technical`, `somewhat`, `not technical`). Conclave Studio passes it; otherwise ask for the three in one AskUserQuestion round.
- `technical`: ask architecture and data questions directly. `somewhat`: ask only the high-impact ones in plain words. `not technical`: decide technical details yourself and list them under `## Preflight` at the top of the document, each with a one-line reason in plain words.

## 1. Discovery · `docs/product/discovery.md`
Research before writing. Use web search and the repo; keep every URL. Write each section as soon as its research is done, in this order:
1. `## Ideal customer`: specific (who, where, size, how they work today), never "small businesses".
2. `## Value proposition`: one testable sentence.
3. `## Competitors`: 3 to 5 direct and indirect, as a table: name, what they do well, pricing model, the gap they leave.
4. `## Trade-offs`: the tensions this product must navigate and the side it takes.
5. `## Grey zones`: decisions that could go either way, as open questions with options.
6. `## Growth`: where it grows after the MVP.
7. `## Must-haves`: the functions without which the product makes no sense.
8. `## Sources`: every URL used.

## 2. MVP manifesto · `docs/product/mvp-manifesto.md`
Rounds of questions on launch scope and the grey zones that block it. Sections: `## What it is` (two or three sentences), `## Launch agreement` (the minimum that ships; anything else is out), `## Growth after launch`, `## Metrics from day 1` (for each metric: what it measures here, a healthy range for this kind of product, how it is measured; MRR, churn and activation at least when it is paid).
Then create the idea: `conclave --json new idea "<product name>"` and fill it from the manifesto (problem, users, outcome).

## 3. Tech stack · `docs/product/tech-stack.md`
Read what the repo already uses (lockfiles, config). Recommend; don't default to a favorite. Each choice (architecture shape, frontend, backend, database, hosting, auth, payments or key integrations, observability) gets one line of why and when to reconsider it.
- Every real decision becomes an ADR: `conclave --json new adr "<decision>"`, filled with Context (with sources), Decision, Rules (`R-NNNN-k MUST ...`) and Verify, `status: proposed`. Follow the `adr` skill's format.
- `## Decisions`: a table of area, choice, why and the ADR id.
- `## Rejected`: two or three serious alternatives and the evidence that ruled them out.

## 4. Data model · `docs/product/model.md`
A Mermaid `erDiagram`; `## Entities` (name, purpose, key attributes); `## Relationships` (type 1:1, 1:N or N:M and the business reason it exists); `## Indexes` (column and the query that needs it); `## Foreign keys` (on delete and on update). Ask only the modeling questions a person must answer (for example: can a user belong to more than one organization?).

## 5. Business rules · `docs/product/business-logic.md`
`## Invariants` (what must always hold), `## States` (Mermaid `stateDiagram-v2` for anything with a lifecycle), `## Calculations`, `## Edge cases`, and `## Guardrails for coding agents`: checkable directives (what always runs in a transaction, what is never logged, which validations can't be skipped, mandatory and banned patterns).

## 6. Plan · `docs/product/scrum.md`
`## Method` (sprint length, ceremonies, definition of done for an epic, team assumption), `## Epics` with one `### EP-N · Title` per epic (one-line goal and the must-have it traces to), and `## Sprints` with one `### Sprint N · Theme` per sprint and a line `Epics: EP-1, EP-2`. Epics and sprints only: no stories or tasks.

## Gate after every document
When a document is complete, ask one AskUserQuestion with header `Review`, the question `Approve <file>?` and the options `Approve and continue` and `Ask for changes`. On changes, apply them and ask again. Start the next document only after an approval.

## Wrap-up
Summarize in five lines: documents written, the idea id, the proposed ADR ids, the open questions left, and the next step (accept the ADRs in the Decision inbox or with `conclave accept <ID>`, then plan sprint 1 with `/conclave:sprint`).
