---
kind: adr
id: ADR-0005
status: accepted  # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 1.0.0  # semver while proposed; accepting sets 1.0.0 and freezes it
date: 2026-12-12
deciders: [lucasgio]
applies_to: ["studio/backend/src/route.rs", "studio/backend/src/actions.rs", "studio/backend/src/bridge.rs", "studio/backend/src/team.rs", "studio/frontend/src/lib/nextSteps.ts"]
supersedes: []
specs: [SPEC-0005]
accepted: 2026-12-12
---
# ADR-0005: Next actions are typed and routed to a bot by the Studio core

## Context
- Studio v0.1.4 showed a bot's next steps only as text, and the first next-step buttons (PR 73) chose the bot from the words of a command: `/conclave-dev FS-005`, suggested by the PM, went to the PM (seen on the PO's Mac, 2026-12-12).
- The handoff state machine already decides who holds a conclave card (`studio/backend/src/pipeline/mod.rs`, `next()`), but team definitions (`.conclave/team/<role>.md`) say nothing about which actions a bot handles or which paths it owns, and spec tasks carry no area.
- Repos bring their own plugin commands (`/conclave-dev`, `/conclave-close` in the PO's `flowstore` repo) that Studio knows nothing about.
- Claude Code runs already load one Studio MCP server per run, the permission bridge (`bridge.rs`, ADR-0003 R-0003-8), so a second tool on it needs no new process or socket.

## Decision
Every next step is an `Action` with a kind from a closed catalog, and one pure function in the Studio core, `route::route`, decides who runs it from the action, the card, the team definitions and the PO's saved rules. Actions come from board state, a `conclave_next` tool that bots call at the end of a turn, and a per-repo command manifest; when the data can't name exactly one bot, the PO picks.

## Rules
- R-0005-1 MUST decide the bot for a next action only in `route::route` (`studio/backend/src/route.rs`). The UI MUST NOT pick a bot from a command's text.
- R-0005-2 MUST NOT route `accept`, `request_changes` or `answer` to a bot. They open the document or the Decision inbox.
- R-0005-3 MUST return a choice for the PO when the rules leave zero or several bots. MUST NOT fall back to a default bot.
- R-0005-4 MUST turn a command found in a bot's reply into an action only through `.conclave/actions.toml`. A command with no entry MUST become an `unknown` action.
- R-0005-5 MUST append every dispatched action, the bot, the rule that decided, the reason and any PO override to `.conclave/studio/routes.jsonl`.
- R-0005-6 MUST run `implement` and `design` actions in the bot's own worktree (R-0003-7), whatever rule chose the bot.

## Verify
```bash
cargo test -q -p conclave-studio --lib route
! grep -nE "runBot|runInWorktree|assignTask" studio/frontend/src/lib/nextSteps.ts
```

## Alternatives
- Guess the bot from words in the command (`dev`, `review`): rejected, it is a grey zone by design and sent work to the wrong bot.
- Always run with the bot that suggested the command: rejected, the PM plans work that coding bots do.
- Parse the bot's free text for intents with a model call: rejected, it is not deterministic and needs the network (R-0001-4).
- Do nothing and let the PO pick every time: kept only as the last rule, for what the data can't decide.

## Consequences
- Good: the same inputs always give the same bot, with a reason the PO can read, and every decision is logged.
- Good: repos with their own plugins get routing by declaring their commands once.
- Bad: team definitions, spec tasks and repos gain new optional data (`handles`, `owns`, `[area]`, `actions.toml`) that someone has to keep up to date.
- Bad: bots on Codex can't call `conclave_next` until its app-server tool registration is verified, so their steps come only from board state and the manifest.

## Out of scope
- Bots handing work to each other without the PO's click.
- Several bots of one role, load balancing and run queues.

## Open questions
- [x] Where saved routing rules live → a) In the repo, `.conclave/routing.toml`, shared with the team (PO, 2026-12-12)
- [x] Area names → b) Each repo defines them in `.conclave/config.toml`, with `api`, `web`, `db`, `design`, `infra` as the default (PO, 2026-12-12)
- [x] Start the next bot on its own when the state machine names it → b) No, wait for the PO's click (PO, 2026-12-12)
