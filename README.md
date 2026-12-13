# Conclave Studio

[![CI](https://github.com/giolabs/conclave-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/giolabs/conclave-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/giolabs/conclave-studio)](https://github.com/giolabs/conclave-studio/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**ADRs and specs with no grey zones, and a team of bots that builds from them.** Conclave Studio has two parts that work on the same documents in your repo:

- **The desktop app** (macOS): a team board, a handoff flow and a decision inbox for a team of bots (PM, Tech Lead, Backend, Frontend, Designer, QA) running on Claude Code or Codex, with you as product owner. It bundles the `conclave` CLI.
- **The `conclave` CLI and its Claude Code plugin** (macOS and Linux): a Rust binary and a set of skills that
  - build a **local memory** of every markdown file in the repo (plus `CLAUDE.md` and `.claude/rules`) as a binary tree in `.conclave/memory.idx`, which never leaves your machine;
  - create **ideas, ADRs, specs (feature or bug) and sprints** from short, versionable templates, with headings compatible with OpenSpec and Spec Kit;
  - mark every assumption with `[?]` and every doubt in `## Open questions`, and **refuse to accept** a document while any remain;
  - run the `## Verify` commands of every accepted ADR to check that the code follows its rules.

The agents propose and draft in short rounds; you decide. Only a person can accept an ADR: in the app, with a click and a confirmation, or in a terminal with `conclave accept`.

> This project used to be called **Conclave SDD** (`giolabs/conclave-sdd`). GitHub redirects the old links, and Claude Code moves an installed `conclave-sdd@giolabs` plugin to its new name, `conclave@giolabs`, the next time the marketplace updates (`claude plugin marketplace update giolabs`). The skills are now `/conclave:adr`, `/conclave:spec` and so on.

## Desktop app (macOS)

Bots draft and build; only you accept an ADR or mark a spec ready. The app reads and writes the same documents as the CLI, so you can switch between them at any time.

1. Download the Conclave Studio `.dmg` from the [releases page](https://github.com/giolabs/conclave-studio/releases) and drag the app to Applications. It needs macOS 13 or later. A file ending in `-unsigned.dmg` is not notarized: after the first launch attempt, allow it under System Settings → Privacy & Security → Open Anyway.
2. Install [Claude Code](https://code.claude.com/docs) or the Codex CLI (or both) and sign in to each from your terminal. Studio checks this on first launch and shows what is missing.
3. Open a repository. If it has no conclave config yet, Studio offers to set it up.

Studio has no account of its own and never sees your credentials. It runs the `claude` and `codex` CLIs you installed, under the login you already have in them, on your machine. Whether your plan allows that use is governed by each provider's terms: see Anthropic's [legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) page and OpenAI's [Codex authentication](https://developers.openai.com/codex/auth) page.

The **Requirements** screen lists what Studio needs on your Mac and in the repository, and installs or repairs each piece only after showing you the exact command or diff. The `conclave` command is built into the app: "Add to PATH" there links it into `~/.local/bin`, so the terminal and the Claude Code plugin use the same version as Studio.

**Team settings → Models and effort** chooses the model and effort of each bot. Start from a template (Max quality, Balanced, Economy) and change any bot; each bot's choice is saved in its `.conclave/team/<role>.md`, so the team's setup is versioned with the repo. Claude Code bots take the aliases `opus`, `sonnet` and `haiku`, which follow the newest version of each model; Codex bots take the models your Codex account lists. You can also put the whole team on one model for a while, and turn on the usage guard: above a plan-usage threshold (80% by default) it moves the PM, Designer and QA bots one level down until the limit resets, never the Tech Lead or Backend. Team-wide choices live in `.conclave/team/models.toml`.

Studio writes its errors and warnings, and those of bot runs, to `~/Library/Logs/Conclave Studio/studio.log` ("Open logs" on the Requirements screen shows it in Finder). The file holds no prompts, document text or credentials, and is kept under 2 MB. The app can be switched between English and Spanish from the sidebar footer; bots that are waiting for an approval keep waiting across the switch.

New to the app? A guided tour of 14 stops is offered after onboarding and can be replayed from **Help** at the bottom of the sidebar (⌘?), which also opens [Working with Conclave Studio](docs/guide/working-with-conclave-studio.md) inside the app: a walk through a feature from idea to merged code, screen by screen.

Development and release notes are in [`studio/README.md`](studio/README.md).

## Install the CLI and plugin

macOS (Apple Silicon and Intel) and Linux (x86_64 and arm64). Windows is not supported yet.

### In Claude Code (recommended)

Inside Claude Code:

```
/plugin marketplace add giolabs/conclave-studio
/plugin install conclave@giolabs
```

Or from your shell:

```bash
claude plugin marketplace add giolabs/conclave-studio
claude plugin install conclave@giolabs
```

The first session after installing downloads the `conclave` binary that matches the plugin version from GitHub Releases, checks its SHA-256, and keeps it in `~/.local/share/conclave/bin`. When the plugin updates (`/plugin marketplace update giolabs`), the next session fetches the new binary. If there is no release for your system, it builds from source with `cargo`.

Inside Claude Code the skills call the binary for you. To also use `conclave` in your terminal (`conclave init`, `conclave tui`, `conclave accept`), install it on your `PATH` with one of the options below.

### Terminal only

```bash
curl -fsSL https://raw.githubusercontent.com/giolabs/conclave-studio/main/scripts/install.sh | bash
```

Installs the latest release into `~/.local/share/conclave/bin` and links it as `~/.local/bin/conclave`. Pin a version with `CONCLAVE_VERSION=0.1.5`, or choose the link directory with `CONCLAVE_BIN_DIR`.

With Rust installed you can build it instead:

```bash
cargo install --locked --git https://github.com/giolabs/conclave-studio --tag v0.1.5
```

### Uninstall

```bash
claude plugin uninstall conclave@giolabs
rm -rf ~/.local/share/conclave ~/.local/bin/conclave
```

### Development

`cargo build --release` and `claude --plugin-dir .`. The plugin's `bin/conclave` wrapper prefers `target/release/conclave` when it exists. `bash scripts/install-test.sh` tests the installer against a local release mirror.

### Releasing

Bump `version` in `Cargo.toml`, `.claude-plugin/plugin.json`, `studio/src-tauri/Cargo.toml` and `studio/src-tauri/tauri.conf.json`, write the notes in `docs/releases/vX.Y.Z.md`, merge, then push a `vX.Y.Z` tag. The release workflow checks that the tag matches all four, builds the four binaries (static musl on Linux) and the signed Conclave Studio `.dmg` (see [`studio/README.md`](studio/README.md) for the secrets it needs), and publishes them with `SHA256SUMS` and `install.sh`.

## Usage in Claude Code

| Command | What it does |
|---|---|
| `/conclave:init` | Sets up the repo: stack, SDD framework, harness, memory |
| `/conclave:adr` | Researches and drafts an ADR with you, down to zero grey zones |
| `/conclave:spec` | Feature or bug spec with business rules and scenarios |
| `/conclave:sprint` | Sprint with `ready` specs, capacity and risks |
| `/conclave:check` | Reviews the diff against the rules of the ADRs that apply |
| `/conclave:discovery` | Turns an idea into a discovery, MVP manifesto, stack, model, rules and a plan of epics and sprints |
| `/conclave:design` | Design system, screen map, one prompt per screen and the screens, in Pencil or Claude Design |

## Usage in the terminal

```bash
conclave init                       # interactive wizard
conclave learn                      # tutorial: how to write a good ADR and a good spec
conclave new idea "Offline mode"
conclave new adr "Cursor pagination"
conclave lint --strict              # structure + grey zones, with line numbers
conclave context src/api/orders.ts  # which ADRs govern this file
conclave accept ADR-0001            # interactive terminal only
conclave check                      # runs the Verify commands of accepted ADRs
conclave check ADR-0001             # runs the Verify commands of one ADR, whatever its status
conclave status                     # text summary
conclave tui                        # live dashboard (see below)
conclave search "authentication"
conclave export SPEC-0003           # to OpenSpec, Spec Kit or GSD (the repo's framework)
conclave import scrum --dry-run     # convert the Scrum Conclave plugin's conclave/ folder
```

Every command accepts `--json` (that is what the agent uses).

## Live dashboard: `conclave tui`

Claude Code cannot display a TUI, so the dashboard runs in another terminal next to it: a tmux pane, the IDE terminal or an ADE. It refreshes on its own every time a markdown file changes, whether Claude, you or git changed it.

- **Dashboard** (`1`): ADRs, specs and sprints with status, grey zones, details and how far each one is from being accepted. `a` accepts (after confirmation), `e` opens the doc in `$EDITOR`.
- **Grey zones** (`2`): every open question and every `[?]` with its context. If Claude left options, `enter` or the option's letter chooses one and writes it into the document. A `[?]` is confirmed as is with `enter` or fixed with `e`.
- **Init**: if the repo has no config, it starts with the wizard.

Option format (written by the skills):

```markdown
## Open questions
- [ ] FIFO or standard?
  - a) FIFO, per-order ordering matters ★
  - b) Standard, more throughput
```

Choosing `a` leaves `- [x] FIFO or standard? → a) FIFO, per-order ordering matters`. The markdown files stay the source of truth: the TUI only edits them.

## Lifecycle

| Type | Statuses | Reaches its final status with |
|---|---|---|
| ADR | `proposed` → `accepted` (→ `superseded` / `rejected`) | `conclave accept`: version 1.0.0, immutable |
| Spec | `draft` → `ready` → `done` | `conclave accept` |
| Sprint | `planned` → `active` → `closed` | `conclave accept` |

An accepted ADR is not edited: if the decision changes, write a new one with `supersedes`.

## Export to OpenSpec, Spec Kit and GSD

`conclave export SPEC-NNNN` translates a spec with no grey zones, together with the ADRs in its `adrs:`, into the format of the repo's framework (or the one given with `--to`). It validates the result against that framework's rules and writes everything or nothing. `--dry-run` validates without writing.

| Framework (verified version) | Where it writes | ADRs go to |
|---|---|---|
| OpenSpec 2.3.0 | `openspec/changes/spec-nnnn-<slug>/`: `proposal.md`, `tasks.md`, `.openspec.yaml`, `specs/<capability>/spec.md` | `design.md` |
| Spec Kit 1.5.0 | `specs/NNN-<slug>/`: `spec.md`, `tasks.md` | `research.md` |
| GSD Core 1.24.0 | `.planning/phases/NN-<slug>/NN-SPEC.md` (`--phase N` for an existing phase) | `## Constraints` |

For OpenSpec, set `capability: <kebab-name>` in the spec's frontmatter; otherwise the title slug is used. Every generated file carries the `conclave: SPEC-NNNN` marker: conclave never overwrites a file without that marker, and regenerating one of its own requires `--force`. The decisions are in [ADR-0002](docs/adr/ADR-0002-export-to-sdd-frameworks.md).

## Configuration

`.conclave/config.toml` (committed): language, solo/team mode, SDD framework, folders and prefixes, research sources. `.conclave/memory.idx` is a cache: it is gitignored and regenerated with `conclave scan`.

### Document language

Headings and frontmatter keys are always in English, so OpenSpec and Spec Kit can parse them. The prose and the guidance comments in the templates follow `lang`:

- `lang = "en"` (default for new repos): English templates.
- `lang = "es"`: Spanish templates. Existing repos with `lang = "es"` keep working unchanged.

Pick it in `conclave init` or with `conclave init --yes --lang es`.

## Roadmap

Where Conclave Studio is going. Each item becomes an idea, then ADRs and specs in this repo before it is built, so the details below can change; the [issues](https://github.com/giolabs/conclave-studio/issues) track the work.

### Shipped

- **v0.1** — the `conclave` CLI and Claude Code plugin (ideas, ADRs, specs, sprints, `## Verify` rules, local memory, export to OpenSpec, Spec Kit and GSD) and Conclave Studio for macOS: team board, live handoff flow, decision inbox, onboarding, requirements, setup wizard, per-bot models, guided tour, English and Spanish.

### Next: v0.2 — See the architecture before it is built

An engineer should see what a spec will do to the system before any bot writes code. Studio builds a model of the repository's architecture and draws it as a **layer diagram**, then overlays what the accepted ADRs and the spec in review would add or change.

- **Understand the project.** Detect the stack and framework (for example Next.js, NestJS, Spring, Rails, Django, Axum, Flutter) and the architectural pattern in use: layered, hexagonal / clean, MVC, feature-sliced, modular monolith. All analysis is local and static (folder layout, imports, manifests), like the rest of conclave.
- **Make the rules explicit.** Turn the pattern into layers and allowed dependencies (UI → application → domain, infrastructure behind ports), written as an ADR with `## Verify` commands, so `conclave check` keeps the code honest.
- **Show the result of a spec.** For a spec, show the target architecture: the modules, endpoints, entities and adapters each task will create or touch, highlighted on the diagram, with the dependencies that would break a rule shown in red before the code exists.
- **Before and after.** Compare the current architecture with the one the spec leads to, and attach the diagram (Mermaid or C4) to the spec so it is reviewed in the pull request too.
- **In the CLI as well.** `conclave arch` writes the model to `.conclave/architecture.json` and prints the diagram, so the plugin and other tools can use it.

### Later

- **v0.3 — Work where the team works.** Bots open and update pull requests, and the board follows their reviews and CI; import tickets from GitHub Issues, Jira or Linear as ideas; several repositories in one workspace.
- **v0.4 — Beyond one Mac.** Conclave Studio for Linux and Windows, a Homebrew tap, and more agent runtimes next to Claude Code and Codex.
- **Ongoing.** A documentation site, more document languages, and templates for more SDD frameworks.

Ideas for the roadmap are welcome as [feature requests](https://github.com/giolabs/conclave-studio/issues/new/choose).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the setup and the rules; every pull request is reviewed and approved by the maintainer before it merges. This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md), and security issues go through [SECURITY.md](SECURITY.md).

## Decisions for this project

See [docs/adr](docs/adr) and [docs/specs](docs/specs).

## License

[MIT](LICENSE) © Giolabs
