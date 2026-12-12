---
kind: spec
id: SPEC-0005
type: feature           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: 2026-12-12
adrs: [ADR-0005]
---
# SPEC-0005: Route next actions to the right bot

## Why
When a bot finishes, Studio shows its next steps as buttons, but it can't tell which bot should run them: a `/conclave-dev FS-005` suggested by the PM went to the PM. Today the PO has to pick a bot for every suggested command. Studio should send each action to the bot that owns it, say why, and ask the PO only when the data can't decide.

## Scope
- A closed catalog of action kinds: `capture_idea`, `plan_sprint`, `close_sprint`, `write_adr`, `revise_adr`, `write_spec`, `split_tasks`, `implement`, `design`, `review`, `verify`, `accept`, `request_changes`, `answer`, `unknown`.
- `route::route` in `studio/src-tauri/src/route.rs`: a pure function from an action, its card, the team and the saved rules to a route (a bot and where it runs, the PO, or a choice for the PO), with the rule that decided and a reason.
- New optional data: `handles` and `owns` in `.conclave/team/<role>.md`, an `[area]` tag at the start of a spec task, `areas` in `.conclave/config.toml`, saved rules in `.conclave/routing.toml`, and a command manifest in `.conclave/actions.toml`.
- Tauri commands `next_actions` (planned actions with their routes) and `dispatch_action` (route and run, with the PO's pick and an optional saved rule). Every dispatch is appended to `.conclave/studio/routes.jsonl`.
- A `next` tool on Studio's MCP server (`mcp__conclave__next`) that Claude Code bots call at the end of a turn, and a `next_actions` bot event that carries what they proposed.
- Repos planned with the Scrum "Conclave" plugin (`conclave/` folder): Studio reads its ADRs and the stories of open sprints, read only, as board cards. A story's `discipline` is its area, and a story waiting to start runs the plugin's `/conclave-dev <ID>` in the routed bot's worktree.
- The Next step card shows the reason for a route, lets the PO pick among the candidates when Studio can't decide, and offers to remember that choice.

### Non-goals
- Bots handing work to each other without the PO's click.
- Several bots of one role, load balancing and run queues.
- The `next` tool on Codex: Codex bots get next steps from the board and the manifest only.

## Business rules
1. BR-1: The same action, card, team and saved rules always give the same route.
2. BR-2: `accept`, `request_changes` and `answer` are the PO's. They open the document or the Decision inbox and never start a bot.
3. BR-3: When the rules leave zero or several bots, the PO picks among the candidates. There is no default bot.
4. BR-4: A command found in a bot's reply becomes an action only through `.conclave/actions.toml`; any other command is `unknown`.
5. BR-5: `implement` and `design` always run in the bot's own worktree.
6. BR-6: The rules apply in this order: PO-only, the bot that holds the card, the card's implementer, the task's area, the paths a bot owns, the only bot that handles the kind, a saved rule, the PO's pick.

## Requirements
### Requirement: Route by the data, not the words
The system SHALL decide the bot for an action only from its kind, card, area, paths, the team's `handles` and `owns` and the saved rules.

#### Scenario: A coding command suggested by the PM goes to the area's bot
- **GIVEN** `.conclave/actions.toml` maps `/conclave-dev` to `implement` with artifact `$1`, and the Backend bot handles `implement:api`
- **WHEN** the PM suggests `/conclave-dev FS-005` and the action carries area `api`
- **THEN** the route is the Backend bot in its worktree `FS-005`, decided by the area rule

#### Scenario: Two bots fit and the PO picks
- **GIVEN** an `implement` action with no area, no owner and no saved rule
- **WHEN** Studio routes it
- **THEN** the route is a choice between Backend, Frontend and Designer, and nothing runs until the PO picks

#### Scenario: The PO's pick is remembered
- **GIVEN** the PO picked Frontend for an `implement` action with area `mobile` and checked "Remember for this kind of task"
- **WHEN** the next `implement` action with area `mobile` is routed
- **THEN** it goes to Frontend by the saved rule in `.conclave/routing.toml`

### Requirement: The PO's actions stay the PO's
The system SHALL route `accept`, `request_changes` and `answer` to the PO.

#### Scenario: A bot proposes to accept an ADR
- **GIVEN** the Tech Lead proposes `accept` on ADR-0007
- **WHEN** Studio routes it
- **THEN** the route opens ADR-0007 for the PO and no bot runs

### Requirement: Unknown commands are not guessed
The system SHALL turn a command with no manifest entry into an `unknown` action that the PO routes.

#### Scenario: A command the repo did not declare
- **GIVEN** `.conclave/actions.toml` has no entry for `/deploy`
- **WHEN** a bot suggests `/deploy staging`
- **THEN** the action is `unknown` and the PO picks among all bots

### Requirement: Stories of the Scrum plugin are tasks
The system SHALL show the stories of open sprints in `conclave/sprints/` as task cards and route them like conclave tasks, without writing to `conclave/`.

#### Scenario: A planned sprint fills the board
- **GIVEN** `conclave/sprints/SPRINT-000/stories/FS-005-*.md` with `status: ready` and `discipline: "devops"`, and SPRINT-000 is active
- **WHEN** the PO opens the Team board
- **THEN** FS-005 is in Tasks, waiting for the PO, and its next step runs `/conclave-dev FS-005` with the Backend bot in its worktree, by the area rule (`infra`)

### Requirement: Every dispatch is logged
The system SHALL append each dispatched action to `.conclave/studio/routes.jsonl` with the bot, the rule, the reason and whether the PO overrode the route.

#### Scenario: The PO overrides a route
- **GIVEN** an action routed to Backend by the area rule
- **WHEN** the PO runs it with Frontend
- **THEN** the log line names Frontend, the area rule and `override: true`

### Requirement: Bots propose their next steps
The system SHALL give Claude Code bots a `next` tool and show what they propose as routed next steps.

#### Scenario: The Tech Lead proposes a spec
- **GIVEN** the Tech Lead calls `mcp__conclave__next` with `write_spec` for ADR-0007 before its turn ends
- **WHEN** the turn completes
- **THEN** a `next_actions` event carries the proposal and the Next step card offers it, routed to the Tech Lead

## Tasks
1. Router core with the catalog and the eight rules, table-driven tests → verify: `cargo test -q -p conclave-studio --lib route`
2. `handles` and `owns` in team definitions, `[area]` in spec tasks, `areas` in the config → verify: `cargo test -q -p conclave-studio --lib team && cargo test -q -p conclave-studio --lib board`
3. Command manifest, saved rules and the routes log → verify: `cargo test -q -p conclave-studio --lib actions`
4. `next` tool on the bridge and the `next_actions` bot event → verify: `cargo test -q -p conclave-studio --test bridge`
5. Scrum plugin stories and ADRs on the board → verify: `cargo test -q -p conclave-studio --lib scrum`
6. `next_actions` and `dispatch_action` commands; the Next step card uses them → verify: `cd studio && npx vitest run src/notifications.test.tsx && ! grep -nE "runBot|runInWorktree|assignTask" src/lib/nextSteps.ts`

## Open questions
