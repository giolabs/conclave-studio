# Working with Conclave Studio

A day-to-day instruction manual for working with Studio. It follows one feature from the first idea to merged code, and stops at every screen of the app on the way. You play the **product owner (PO)**: the bots draft, build and review; only you accept a decision, mark a spec ready or approve reviewed work.

If you prefer the terminal, every step that touches documents also has a `conclave` command or a `/conclave:` skill in Claude Code. They read and write the same markdown files as the app, so you can switch at any time.

- [Prologue](#prologue)
- [1. Set up](#1-set-up)
- [2. Find your way around](#2-find-your-way-around)
- [3. The loop: idea → ADR → spec → tasks → code → review](#3-the-loop-idea--adr--spec--tasks--code--review)
- [4. The Decision inbox](#4-the-decision-inbox)
- [5. Reading a document](#5-reading-a-document)
- [Operations room](#operations-room)
- [6. Watching the team: Handoff flow, Activity and Bot detail](#6-watching-the-team-handoff-flow-activity-and-bot-detail)
- [7. Documents, Sprints and search](#7-documents-sprints-and-search)
- [Discovery, Roadmap and delivery](#discovery-roadmap-and-delivery)
- [Architecture Preview](#architecture-preview)
- [8. Your team: runtimes, models and effort](#8-your-team-runtimes-models-and-effort)
- [9. Requirements, logs and troubleshooting](#9-requirements-logs-and-troubleshooting)
- [AI Slop and AI Security](#ai-slop-and-ai-security)
- [10. The same work from the terminal and Claude Code](#10-the-same-work-from-the-terminal-and-claude-code)
- [Where things live in your repo](#where-things-live-in-your-repo)
- [Keyboard shortcuts](#keyboard-shortcuts)

## Prologue

### What is Conclave Studio?

Conclave Studio is a local workspace for building software with an AI-assisted team. It connects product intent, engineering decisions and implementation around a Git repository. You work as the product owner. The PM and Tech Lead draft ideas, ADRs and specs. Implementation bots take tasks, QA reviews the result, and you decide what moves forward.

The Markdown files in your repository keep the history of what the team agreed to and why. Studio makes that work visible through the board, the decision inbox and the handoffs. Claude Code and Codex provide the agent runtimes.

### What are we trying to achieve?

- **Make decisions reviewable.** Record the options, trade-offs and acceptance criteria before implementation starts.
- **Keep work traceable.** Follow an idea through its ADR, SPEC, tasks and review, and see who owns the next step.
- **Keep the team in control.** Ask for changes, confirm decisions and review evidence at the points where it matters.
- **Keep the workflow portable.** Use the same project files in Studio, Git, the terminal and the team's review process.

### Where are we headed?

The next step is to make the impact of a proposed feature visible earlier. Architecture Preview connects a specification and its acceptance criteria to the layers, files and ADR rules it may affect. The goal is to review the shape of the change while it is still possible to change the plan.

Longer term, the roadmap explores connecting decisions and tasks to pull requests, CI and issue trackers, working across repositories in one workspace, and making Studio available on more platforms. Those items are planned directions. The chapters below explain the workflows available in the app.

## 1. Set up

You need a Mac with macOS 13 or later, a git repository, and at least one bot runtime: [Claude Code](https://code.claude.com/docs) or the Codex CLI, installed and signed in from your terminal.

1. Download the `.dmg` from the [releases page](https://github.com/giolabs/conclave-studio/releases) and drag Conclave Studio to Applications.
2. On first launch, the onboarding walks you through four steps:
   - **Welcome**: choose English or Spanish, then continue through the Studio sign-in screen. You can continue locally.
   - **Runtimes**: Studio checks that `claude` and/or `codex` are installed and signed in. One runtime is enough. A missing sign-in opens Terminal on the CLI's own login command; Studio never sees your password or tokens.
   - **First project**: pick a repository. If it has no `.conclave/config.toml`, Studio shows what `conclave init` will write (language, SDD framework, solo or team mode) and does it on your click.
   - **Your team**: the PO (you) and six bots: PM, Tech Lead, Backend, Frontend, Designer and QA. Each one runs on Claude Code by default; switch any of them to Codex here or later.
3. A repository you open later without a `.conclave/config.toml` gets the **setup wizard**, the same questions as `conclave init` in a terminal: what Studio found (stack, SDD framework, `CLAUDE.md`/`AGENTS.md`), the SDD framework, the prose language and team mode, the four document folders and their id prefixes, and the research sources bots may use. A panel on the right shows the files and the exact `config.toml` it will write, updated as you answer, and nothing is written until **Set up conclave** on the review step. **Use defaults** skips to the review with what `conclave init --yes` picks.
   - When the repository has no SDD framework, picking OpenSpec, Spec Kit or GSD shows the framework's own install and setup commands (for example `openspec init --tools claude,codex`). They run only on your click, without sudo; Studio never installs Node.js, Python or uv for you and says so when one is missing. **Run in Terminal** runs the same command where you can watch it.
4. Open **Requirements** in the sidebar once to see that everything is green, and use **Add to PATH** if you want the `conclave` command in your terminal. It is the same binary the app uses.

Studio can work locally. Bots run the `claude` and `codex` CLIs under the login you already have in them, on your machine. Whether your plan allows that use is governed by each provider's terms (see the [README](../../README.md#desktop-app-macos)).

## 2. Find your way around

The **sidebar** is always on the left:

- **Projects**: the open repository and the ones you opened before. Switch with a click; **Add repository…** opens another; the **×** next to the open repository closes it and goes back to the picker (the next launch starts there too). Only one repository is open at a time, and Studio refuses to switch while bots are running in it.
- **Work** contains Team board, Roadmap and Sprints.
- **Executions** contains Operations room and Handoff flow. **Decisions** opens the Decision inbox and shows how many items need a response.
- **Project** contains Documents, Requirements and the Quality and security group for AI Slop and AI Security on desktop. **Team settings** sits below the four groups. The agents and their statuses stay at the bottom of the sidebar while you scroll the menu.
- **Team**: you and each bot, with what it is doing right now (Thinking, Working, Waiting for PO, Blocked, Idle). Click a bot to open its detail.
- **Runtimes and Usage**: how full the context window of each runtime is and, once a bot run reports it, how much of your plan's 5-hour and weekly limits you have used. **Pause all** / **Resume all** stops or restarts every bot at once.
- **Footer**: **Help** (⌘?), with the guided tour, a jump to any of its stops, the instruction manual, keyboard shortcuts and the logs. In Graphite, use **Settings → Appearance and language** to change the app language. Bot messages use that language on the next run. Documents keep the repository's `lang`.

Every screen has a toolbar with its title, a breadcrumb, a **Search** field (⌘K) and, on the board, **New idea**. Panels can be resized by dragging their edge and collapsed; the window remembers the sizes.

## 3. The loop: idea → ADR → spec → tasks → code → review

The **Team board** is the whole pipeline in columns: **Idea, ADR, Spec, Tasks, Code, Review, Done**. Each card is one document or task; its avatar is the role that holds it now. A pulsing card is waiting for you. **Board / List** switches between columns and a table, and the header shows the active sprint and its day.

Who holds a card next is fixed by the app, not chosen by the bots:

| Stage | Holder | What happens | Moves on when |
|---|---|---|---|
| Idea | PM bot | Writes your idea as an `IDEA-NNN` document: problem, users, outcome. | The PM finishes → ADR, Tech Lead |
| ADR | Tech Lead bot | Researches and drafts the `ADR-NNNN`, with evidence tags and `MUST` rules. Anything it cannot settle becomes a grey zone for you. | It finishes → ADR, you |
| ADR | You | Answer grey zones, then **Accept** or **Request changes**. | Accept → Spec, Tech Lead. Changes → back to Tech Lead with your note |
| Spec | Tech Lead bot | Writes the `SPEC-NNNN` with business rules, scenarios and `## Tasks`. | It finishes → Spec, you |
| Spec | You | Same as an ADR: answer, then accept (marks it `ready`) or send it back. | Ready → its tasks appear in Tasks |
| Tasks | You | Review the PM’s suggestion and confirm the assignee in Decision Inbox. | Start implementation from Team board → Code |
| Code | Implementing bot | Works in its own git worktree and branch, runs the task's verify command, opens one PR per task. | It finishes → Review, QA |
| Review | QA bot | Reviews the PR against the spec and runs `conclave check`. | Pass → Review, you. Changes → back to the implementer |
| Review | You | Approve, or request changes with a note. | Approve → Done |

When a SPEC becomes ready, the PM can recommend a bot for each task and explain its choice. For a SPEC that is already ready, use **Ask PM for a recommendation** in Decision Inbox. **Confirm assignment** saves the assignee. On Team board, choose **Start implementation** to create the task’s worktree and open its execution. When Git has no first commit, confirming an assignment asks the Tech Lead to prepare a local baseline from the SPEC and linked ADRs. The assignment stays in place while Git is prepared. If preparation needs your input, Team Board offers a retry and a file review.

Two rules hold everywhere:

- **No grey zones, no progress.** A document with open questions or `[?]` assumptions cannot move to a later stage. Studio tells you how many are left.
- **Only a person accepts.** Accepting writes `status: accepted` to the repository as you, after a click and a native confirmation dialog. Bots cannot do it, and an accepted ADR is never edited again: a changed decision is a new ADR that `supersedes` it.

### Start a feature

1. Click **New idea** (or type in the Activity composer at the bottom right, "Tell the team what to do next…"). Describe the problem in plain words; it goes to the PM bot.
2. Watch the card appear in **Idea**, then move to **ADR** when the PM hands it to the Tech Lead.
3. When the ADR card pulses, it is your turn: open the **Decision inbox**.

![Team Board with cards in different stages](./images/manual/en/team-board.webp "Read the columns from Idea to Done. Open the next-step card when Studio needs your decision.")

## 4. The Decision inbox

The **Pending** view has collapsible groups for **Agents waiting**, **Documents to review** and **Tasks to assign**. Search includes tickets inside collapsed SPEC groups. Use **Decided** to find previous decisions.

- **ADRs and specs ready for you.** The detail shows each grey zone as a question with the options the bot found and the one it recommends. Pick one per question (or add a note), then **Accept**. Studio writes your answers into the document, and the bot sees your note on its next turn. **Request changes** sends it back and needs a note.
  - **If you accept** lists what accepting unlocks or changes: tasks that can start, documents that become superseded.
  - **Verify** shows the `conclave check <ID>` command and the result of its last run; **Ready to accept** lists the sections with no grey zones left.
  - A document with grey zones that no bot handed to you (written by hand, or converted from another tool) waits here too. A question that came without options takes your answer in words; assumptions marked `[?]` and an empty `applies_to` are listed under **Fields to complete** with the section and the information each field needs. Edit them yourself or ask the bot to fill them in.
- **Questions from a bot.** When a bot asks you something mid-run, its question shows as a card with options. Your answer goes straight back to the waiting bot.
- **Tool approvals.** **Review a permission** on the Team board, in the Operations room or in a notification opens the exact request in the Decision inbox. Review the full command or file path before deciding. After you approve, Studio returns to that execution’s log.
- **Tasks to assign.** Expand a SPEC to see its tickets. Open a ticket to review the objective and its verification command, when provided. Pick a bot and confirm the assignment. The bot starts in its own worktree and hands the task to QA when it is done.

Select **Ask Tech Lead bot** on a draft to ask why it recommends an option. The reply appears alongside the decision. If you ask the bot to fill in unresolved assumptions, Studio refreshes the questions as the Markdown changes. Once the run ends, review the added and removed lines before you accept. **Request changes** records the note and returns the draft to its author for review.

![Decision Inbox showing items waiting for review](./images/manual/en/decision-inbox.webp "Open an item to review the proposal and see the actions it supports.")

## 5. Reading a document

Click any card or document id to open **Document detail**:

- **Rendered / Source** and **Diff vs** a previous version or the last commit.
- **On this page**: an outline of the sections.
- **Status** and the grey zones left. If any remain, the app sends you to the Decision inbox to answer them first.
- **Ask the author**: a side chat with the bot that wrote the document. Ask why it chose something, ask for the alternatives considered, or ask it to explain the rules. It answers there and changes nothing in the repository. The last ten exchanges about the document stay in the chat when you come back to it.

<!-- chapter: operations-room -->
## Operations room

Open **Executions → Operations room** in the workspace sidebar. The top of the room shows who is working, how many items need your attention and the latest result. **Needs your decision** lists questions, permissions and tasks grouped by spec. Filter the activity history by agent or event type to find messages, document changes and handoffs. **Mark all read** clears the notifications badge. Decisions and permissions still need your response. Turn off **Follow latest** to read earlier activity, then select **Back to latest** to catch up.

![Operations room timeline and pending decision drawer](./images/manual/en/operations-room.webp "Open a decision alongside the recorded activity of the team.")

- Select **Preview** on a document to read its Markdown alongside the timeline. **Open in Documents** opens the full workspace view. Drafts without an ID open as read-only Markdown.
- Select **Review decision** to see the proposal, related document and recorded impact. Where Studio allows it, you can accept through the native confirmation or request changes with a note. Use **Open in Decision inbox** for grey zones or task assignment. Discovery questionnaires open in the Discovery wizard so the PM waits for the complete answer.
- When an agent stops, the timeline shows the reported reason and the reset time if available. Open the agent usage screen to inspect the limits or return to Discovery to resume or switch agents.

## 6. Watching the team: Handoff flow, Activity and Bot detail

**Handoff flow** is the live view of the team:

- **Map**: one card per bot with its status, what it is doing right now and how full its context window is. Packets moving on the routes are artifacts changing hands; the bubble shows the last note one bot left another.
- **Interaction**: a timeline with one lane per bot, its work as bars and each handoff as a link with the artifact it carried. Zoom between 15 minutes, 1 hour and the whole sprint.
- **Live feed** shows events as they happen. Filter by **All**, **Between bots** or **For you**. Open pending permissions in the Decision inbox with **Review a permission**.
- **Pause bots** stops every run; **Resume** continues them.

In a narrow window the three views become tabs.

**Activity** (the right panel on the board) keeps every bot message as a folded card you can expand, plus each handoff. The composer at the bottom sends a message to the PM bot.

**Bot detail** (click a bot in the sidebar) shows one bot up close: its current task and history, the handoffs it sent and received, its context meter, and its worktrees (one branch per task). From there you can:

- **Pause**, **Resume** or **Stop** it, or **Run** it with a message.
- Open **Decision Inbox** to confirm a SPEC task assignment. Start confirmed tasks in **Team board**.
- **Continue** a run that was cut off (for example by quitting the app); Studio resumes the same Claude Code session. Bot turns are saved in `.conclave/studio/bots/`, so they survive a restart. Everything each bot says and does is also kept in `.conclave/studio/history/`: Bot detail shows it under **Conversation**, and the **Live feed** of the Handoff flow lists it with the handoffs, newest first.
- Open **Settings** to change its runtime, model, effort, allowed tools and instructions.

### Next steps: who runs what

When a bot finishes, the **Next step** card on the board and the strip on the Handoff flow offer what comes next. Each step is a typed action (`write_spec`, `implement`, `review`…) and Studio decides which bot runs it from data, never from the words of a command (ADR-0005). The card says why: "The Backend bot handles api", "The Tech Lead bot holds ADR-0007". The rules apply in this order:

1. `accept`, `request_changes` and `answer` are yours: the step opens the document or the inbox.
2. The bot that holds the card on the board.
3. The bot that implements the task.
4. The bot that handles the task's area. Tag a spec task with its area: `1. [api] Webhook receiver → verify: …`.
5. The bot that owns the paths the work touches.
6. The only bot that handles that kind of action.
7. A rule you saved.
8. Otherwise you pick among the bots that fit. Check **Remember for this kind of task** to save the pick in `.conclave/routing.toml`.

Bots propose their next steps with the `next` tool Studio gives every Claude Code run. Commands they write in a reply (`/conclave-dev FS-005`) become actions only when the repo declares them in `.conclave/actions.toml`; any other command is a step you route yourself:

```toml
[commands."/conclave-dev"]
action = "implement"
artifact = "$1"        # the first word after the command
area = "api"           # optional

[commands."/conclave-close"]
action = "close_sprint"
```

What each bot handles and owns lives in its file, `.conclave/team/<role>.md`:

```yaml
handles: "implement:api, implement:db, implement:infra"
owns: "src/api/**, migrations/**"
```

The areas a repo uses are `areas = ["api", "web", "db", "design", "infra"]` in `.conclave/config.toml` (that list is the default). Coding actions always run in the bot's own worktree, and every dispatch is logged in `.conclave/studio/routes.jsonl`.

### Repos planned with the Scrum Conclave plugin

Some repos plan with the Scrum "Conclave" Claude Code plugin, which keeps its own files in a visible `conclave/` folder. Studio reads them without changing them: the ADRs in `conclave/product/adr/` (proposed ones in the ADR column, accepted ones in Done) and the stories of every sprint that is not closed (`conclave/sprints/SPRINT-NNN/stories/`) as tasks. A story's `status` sets its column (`ready` → Tasks, `in_progress` → Code, `review` → Review, `done` → Done), and its `discipline` becomes the area for routing (`devops` → `infra`, `backend` → `api`, `frontend` and `mobile` → `web`). Starting a story runs `/conclave-dev <ID>` with the routed bot in its own worktree.

When a set-up project opens, Studio reads its documents in the background (a toast says so; keep working) and lists the formats it found: the Scrum plugin's `conclave/` folder, OpenSpec, Spec Kit, GSD, ADRs in another format, mvp-idea product docs and agent rules. If there is something it can convert, a dialog offers **Convert and reopen**; **Not now** waits until Studio restarts, and **Don't ask again** turns the offer off for that project (`.conclave/studio/convert-dismissed`). Today only the Scrum plugin has a converter; the other formats stay as context the bots read. Converting closes the project, switches to a new branch, `conclave-import-scrum`, writes one conclave document per plugin file with a live log, checks them, and opens the project again. It is `conclave import scrum`, which you can also run yourself (`--dry-run` lists what it would write). Numbers are kept: `ADR-001` → `ADR-0001`, story `FS-005` with its `AC-FS-005.md` scenarios → `SPEC-0005`, `SPRINT-000` → `SPRINT-0000`, with every reference renamed. The plugin's MUST rules become `R-NNNN-N` rules, its grey zones become open questions, and every section it did not record becomes a `[?]` for you to answer. Nothing is imported in a final status: accepted ADRs come back as `proposed` (the old status stays in `imported_status`) so a person accepts them again. The plugin's files stay untouched and nothing is committed. Once imported, the board shows each document once, as its conclave version.

![Handoff Flow map and activity panels](./images/manual/en/handoff-flow.webp "The map shows the bots and their routes. The timeline and live feed add the context for each handoff.")

## 7. Documents, Sprints and search

- **Documents** lists every idea, ADR, spec and sprint in the repository, filtered by kind, with status, version, grey zones and rules. Click one to open it.
- **Sprints** shows each sprint with its dates and the progress of its specs' tasks. Create one with `conclave new sprint` or `/conclave:sprint`; a sprint lists the `ready` specs it covers.
- **⌘K** opens search over ADRs, specs, ideas and notes from anywhere. ↑/↓ move, Enter opens, Esc closes.

![Documents library with repository files](./images/manual/en/documents.webp "Use the list to find documents by type and status, then open a row to read it.")

## Discovery, Roadmap and delivery

### Go from an idea to a plan

Choose **New project** and describe the problem, the people affected and what success would look like. Discovery lets the PM collect context, surface questions and draft the MVP manifesto, technical stack, data model, business rules and delivery plan. Review the proposals and request changes when an assumption needs more work. **Ready to plan** means the product documents can feed the Roadmap.

### Read the Roadmap

Open **Roadmap** from Discovery or the workspace. Read the launch scope and the epics, then select an epic to see its goal and how it fits into the plan. The roadmap reads the Markdown product plan, including `docs/product/scrum.md`.

![Roadmap showing a product goal and epics](./images/manual/en/roadmap.webp "Select an epic to inspect the goal and the work the plan assigns to it.")

### Follow delivery in Sprints

Open **Sprints** to see the sprint goal, the linked specs and their tasks. Use the sprint document when you need the plan in Markdown. The progress you see comes from the actual specs and tasks in the repository.

![Sprint delivery view with a goal and task list](./images/manual/en/sprints.webp "Follow the sprint goal and check how many linked tasks have moved through the board.")

## Architecture Preview

1. Open a SPEC with a valid architecture declaration and choose **View architecture**.
2. Use **Current** to see the observed layers and dependencies. Use **Proposed** to see the files and relationships declared for the feature.
3. Select an acceptance criterion to inspect its linked tasks and the files those tasks would create or change.
4. If a proposed dependency conflicts with an accepted ADR, open the rule from the inspector. You can request changes to the SPEC or draft a separate ADR revision for review.

The proposed diagram is a preview based on the declaration. The observed diagram and repository analysis explain the static evidence Studio could read.

![Proposed architecture layers with a selected criterion and ADR rule](./images/manual/en/architecture-preview.webp "Choose a scenario, compare the observed and proposed dependencies, and open the related ADR from the inspector.")

## 8. Your team: runtimes, models and effort

**Team settings** lists you and the six bots. For each bot you choose:

- **Runtime**: Claude Code or Codex. A runtime that is not signed in is flagged, and **Runtimes and sign-in** helps you fix it.
- **Tools**: what it may run without asking. Everything else waits for your approval in the inbox.
- **Instructions**: the bot's role prompt.

Saving writes the bot's file under `.conclave/team/<role>.md`, so the team's setup is versioned and reviewed like code.

**Models and effort** (from the Team settings toolbar) chooses how much each bot spends:

- **Templates**: Max quality, **Balanced** (the default: Tech Lead and Backend on the strongest model, the rest on a lighter one) and Economy. Change any single bot afterwards and the template becomes Custom.
- **Model and effort per bot.** Claude Code bots take the aliases `opus`, `sonnet` and `haiku`, which follow the newest version of each model; Codex bots take the models your Codex account lists. Picking a Codex model switches that bot to Codex.
- **One model for the whole team**, for a while, without losing each bot's own choice.
- **Usage guard**: above a share of your plan limit (80% by default) it moves the PM, Designer and QA bots one level down until the limit resets. The Tech Lead and Backend never change. **Keep full models** turns it off until the reset.

Team-wide choices live in `.conclave/team/models.toml`.

![Settings for each team role and its runtime](./images/manual/en/team-settings.webp "Open a role to see its model, runtime and instructions.")

## 9. Requirements, logs and troubleshooting

**Requirements** is a health check of **This Mac** (`claude`, `codex`, `git`, `gh`, and `conclave` on your `PATH`) and **This project** (conclave config, `.conclave/team`, the `conclave` Claude Code plugin, `.gitignore`). Each missing piece has a fix that shows you the exact command or diff before it runs, runs only on your click, never uses `sudo` and never edits your shell profile. Project repairs are left uncommitted for you to review. An old `conclave-sdd@giolabs` plugin is offered a one-click move to `conclave@giolabs`.

When something goes wrong:

- **Open logs** (on Requirements) shows `~/Library/Logs/Conclave Studio/studio.log` in Finder. It holds errors and warnings from the app and from bot runs, never prompts, document text or credentials.
- A bot shows **Blocked** or "The last run failed": open its Bot detail, read the last turn, then **Continue** or **Run** it again.
- A card does not move: check its grey zones. A document with any left cannot advance.
- The app was closed during a run: the run shows as interrupted in Bot detail; **Continue** resumes it.

![Requirements grouped by machine and repository](./images/manual/en/requirements.webp "Use the status of each check to find the missing prerequisite before starting work.")

## AI Slop and AI Security

### Review code quality with AI Slop

Open **AI Slop**, select a comparison available for the checkout and run SlopLens. Review the score and open a finding to see its rule, source excerpt and location. Use **Fix with a bot** to prepare a draft that you can review before handing it off.

![SlopLens results and finding details](./images/manual/en/ai-slop.webp "Select a finding to inspect its rule, location and the source excerpt.")

### Review a security audit with AI Security

Run the Cloudflare security audit in a supported runtime and import its JSON report in **AI Security**. Choose the repository or branch scope that matches the report. Open a finding to read its severity, verification verdict and remediation guidance. Review coverage gaps as well as confirmed findings. **Prepare remediation** creates a draft for review.

![Imported Cloudflare report and a selected finding](./images/manual/en/ai-security.webp "Use the report scope, severity and verification verdict to decide what to review first.")

## 10. The same work from the terminal and Claude Code

The app and the CLI share the documents, so use whichever is closer at hand.

In Claude Code, with the plugin installed (`claude plugin install conclave@giolabs`):

| Skill | What it does |
|---|---|
| `/conclave:init` | Sets up the repo: stack, SDD framework, harness, memory |
| `/conclave:adr` | Researches and drafts an ADR with you, down to zero grey zones |
| `/conclave:spec` | Feature or bug spec with business rules and scenarios |
| `/conclave:sprint` | Sprint with `ready` specs, capacity and risks |
| `/conclave:check` | Reviews the diff against the rules of the ADRs that apply |

In the terminal:

```bash
conclave new idea "Offline mode"
conclave lint --strict              # structure and grey zones, with line numbers
conclave context src/api/orders.ts  # which ADRs govern this file: run it before you edit
conclave accept ADR-0007            # the terminal way to accept, interactive only
conclave check                      # runs the Verify commands of every accepted ADR
conclave tui                        # live dashboard in another terminal
conclave export SPEC-0005           # to OpenSpec, Spec Kit or GSD
```

When you write code by hand next to the bots, follow the same habit they do: `conclave context <files>` before editing, and `conclave check` before you open a PR.

## Where things live in your repo

| Path | What it is | Committed |
|---|---|---|
| `docs/adr/`, `docs/specs/`, `docs/ideas/`, `docs/sprints/` (configurable) | The documents: the source of truth | Yes |
| `.conclave/config.toml` | Language, mode, SDD framework, folders | Yes |
| `.conclave/team/<role>.md` | Each bot's runtime, model, effort, tools and instructions | Yes |
| `.conclave/team/models.toml` | Team template, global model, usage guard | Yes |
| `.conclave/actions.toml` | Repo commands and the action each one stands for | Yes |
| `.conclave/routing.toml` | Routing choices you asked Studio to remember | Yes |
| `.conclave/memory.idx` | Local index of every markdown file; regenerated with `conclave scan` | No |
| `.conclave/studio/` | Handoff log, saved bot turns, worktrees of coding bots | No (ignored by its own `.gitignore`) |

Coding bots work in `.conclave/studio/worktrees/<role>-<task>` on a branch named `bot/<role>/<task>`, never in your working tree.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| ⌘K | Search ADRs, specs, ideas and notes |
| ⌘? | Open Help: the tour, this guide and the logs |
| ← / →, Esc | Move through the tour's stops, or leave it |
| ↑ / ↓, Enter | Move through search results and open one |
| Esc | Close search or the model picker |
