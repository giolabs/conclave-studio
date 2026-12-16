# Conclave Studio

<img src="studio/electron/assets/conclave-graphite.svg" alt="Conclave Studio Graphite icon" width="80" height="80">

[![CI](https://github.com/giolabs/conclave-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/giolabs/conclave-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/giolabs/conclave-studio)](https://github.com/giolabs/conclave-studio/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**English · [Español](README.es.md)**

Conclave Studio helps you plan and build software with AI agents while keeping the decisions, specifications and work history in your Git repository. The macOS app uses Electron with a Rust backend. The `conclave` CLI and Claude Code plugin work with the same Markdown files on macOS and Linux.

## Get started on macOS

1. Download the universal DMG from [GitHub Releases](https://github.com/giolabs/conclave-studio/releases/latest) and drag **Conclave Studio** into Applications. The same installer supports Apple Silicon and Intel.
2. Open Studio, continue in local mode and open a Git repository or start a project from an idea.
3. To run agents, install [Claude Code](https://code.claude.com/docs) or the [Codex CLI](https://developers.openai.com/codex/cli), then sign in from your terminal. Studio launches the installed CLIs. Its **Requirements** screen helps you check the setup.

If you're moving from v0.1.x, quit the old app and install the Electron DMG manually. The first launch imports recent repositories and onboarding state into the new profile. If you've already installed the Electron release, use **Help → Check for updates**.

## What's in the workspace

| Screen | What you can do |
| --- | --- |
| **Team Board, Decision Inbox and Handoff Flow** | Track the team's work, review decisions and follow handoffs. Use **Files** in the board to filter the checkout, see Git status and preview files in read-only mode. |
| **Operations room** | Follow agent activity as it happens, preview updated Markdown and open a pending decision directly in the Decision Inbox. |
| **New Project, Discovery, Roadmap and Sprints** | Turn an idea into a project, review the discovery documents and plan delivery. |
| **Architecture Preview** | Open a SPEC to review its acceptance criteria, the proposed layers and files, and the related ADRs. Request a SPEC change or propose an ADR revision from the preview. |
| **AI Slop and AI Security** | Run the locally installed SlopLens CLI and review its findings. Import Cloudflare audit reports and prepare follow-up work. |
| **Help and Appearance** | Open the illustrated manual or keyboard shortcuts and switch between English and Spanish. |

The v0.2.1 installer uses the Graphite icon from the Pencil design in Finder and the Dock. In the workspace, agents can draft decisions and hand off work. You approve ADRs and decide when a spec is ready. Repositories keep their documents and bot sessions locally.

For development, packaging and release signing, see [Studio development and release](studio/README.md).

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

Installs the latest release into `~/.local/share/conclave/bin` and links it as `~/.local/bin/conclave`. Set `CONCLAVE_VERSION` to install a specific release, or use `CONCLAVE_BIN_DIR` to choose the link directory.

With Rust installed you can build it instead:

```bash
cargo install --locked --git https://github.com/giolabs/conclave-studio
```

### Uninstall

```bash
claude plugin uninstall conclave@giolabs
rm -rf ~/.local/share/conclave ~/.local/bin/conclave
```

### Development

`cargo build --release` and `claude --plugin-dir .`. The plugin's `bin/conclave` wrapper prefers `target/release/conclave` when it exists. `bash scripts/install-test.sh` tests the installer against a local release mirror.

### Releasing

Update the versions in the Cargo manifests and lockfile, `.claude-plugin/plugin.json`, and Studio’s npm manifest and lockfile. Add notes in `docs/releases/vX.Y.Z.md` and generate the upgrade snapshot. After merging, push the matching `vX.Y.Z` tag. The workflow publishes the four CLI builds and the universal Electron installer for macOS. It includes signed update assets when release signing is configured. See [Studio’s release instructions](studio/README.md).

## Usage in Claude Code

The CLI indexes Markdown into local repository memory, creates templates for ideas, ADRs, specs and sprints, and checks accepted ADRs with their `## Verify` commands. A document with unresolved assumptions or open questions stays in review.

If you previously installed `conclave-sdd@giolabs`, run `claude plugin marketplace update giolabs` to migrate it to `conclave@giolabs`.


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

- **v0.1** introduced the CLI, Claude Code plugin, local document memory and the first macOS workspace.
- **v0.2** ships the Electron workspace, including Architecture Preview inside a SPEC, Discovery and delivery planning, the file explorer, and quality and security review screens.

### In exploration

- **Guided onboarding by profile.** Preserve the existing path for developers and explore a guided experience for people who want help turning an idea into an app. The design covers the preview, Git repository, publication and plain-language quality and security review while keeping SPECs and ADRs available.
- **Architecture tooling.** Explore exporting the diagram for pull requests and exposing the architecture model through the CLI.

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

[Privacy notice draft](PRIVACY.md) · [Terms of use draft](TERMS.md)
