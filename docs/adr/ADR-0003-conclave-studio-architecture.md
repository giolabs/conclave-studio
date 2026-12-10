---
kind: adr
id: ADR-0003
status: proposed        # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 0.2.0          # semver while proposed; accepting sets 1.0.0 and freezes it
date: 2026-12-10
deciders: [lucasgio]
applies_to: ["studio/**", "src/lib.rs"]
supersedes: []
specs: [SPEC-0004]
---
# ADR-0003: Conclave Studio is a Tauri app that links the conclave core and drives Claude Code and Codex as local subprocesses

## Context
- v0.2 goal (user, 2026-12-10): a macOS desktop app where the human is the Product Owner and PM, Tech Lead, Backend, Frontend, Designer and QA bots move work through idea → ADR → spec → tasks → code → review. It must run on Claude Code and on Codex. This supersedes the "no Codex" line of SPEC-0001 for v0.2 only.
- UI design: `conclave-studio.pen` (pen.dev), 6 screens in light and dark: Team board, Handoff flow, Decision inbox, Document detail, Bot detail, Sign in.
- The conclave core is Rust (ADR-0001). The binary has no `src/lib.rs` today, so nothing else can link it (verified in the repo).
- The Claude Agent SDK ships only for TypeScript and Python. For other languages the docs say to run the CLI as a subprocess with `-p` (code.claude.com/docs/en/agent-sdk/overview, read 2026-12-10).
- `claude -p` supports `--input-format stream-json`, `--output-format stream-json --verbose`, `--resume <session_id>`, `--allowedTools`, `--permission-mode`, `--permission-prompt-tool`, `--agents` and `--plugin-dir`. Subagent messages carry `parent_tool_use_id` (code.claude.com/docs/en/headless, read 2026-12-10).
- `codex app-server` is the interface Codex uses for rich clients like the VS Code extension. It speaks JSON-RPC over stdio JSONL, with threads, turns and items, `item/started` and `item/completed` events, and server-initiated `item/commandExecution/requestApproval` and `item/fileChange/requestApproval`. Its types come from `codex app-server generate-json-schema`, tied to the Codex version. The WebSocket transport is experimental (learn.chatgpt.com/docs/app-server, read 2026-12-10).
- Tauri 2 (2.12.x) bundles extra binaries with `bundle.externalBin` and spawns them with `tauri_plugin_shell` (v2.tauri.app/develop/sidecar, read 2026-12-10).
- Anthropic does not allow third-party developers to offer claude.ai login or its rate limits in their products without approval. OpenAI says app-server authentication "has never been permitted for commercial or hosted services". Open question 1 settles how Studio handles this.

## Decision
Studio is a Tauri 2 app in `studio/`. Its Rust backend links the conclave core as a library, so documents are read, linted and changed by the same code the CLI uses. Each bot run is a child process of the user's installed agent CLI: `claude -p` in stream-json mode for Claude Code, and `codex app-server` over stdio for Codex. The backend turns both event streams into one internal event type that drives the board, the handoff log and bot status. Markdown files stay the source of truth. Studio keeps only disposable runtime state.

## Rules
- R-0003-1 MUST read and write conclave documents through the `conclave` library crate (`src/lib.rs`), not by parsing the CLI's output.
- R-0003-2 MUST drive Claude Code by spawning the `claude` CLI with `-p --input-format stream-json --output-format stream-json --verbose`. MUST NOT bundle Node.js or the Agent SDK.
- R-0003-3 MUST drive Codex through `codex app-server` on stdio. MUST NOT use its WebSocket or Unix socket listeners.
- R-0003-4 MUST map both runtimes' events into one versioned `BotEvent` type before anything reaches the UI. The UI MUST NOT know which runtime produced an event.
- R-0003-5 MUST only accept an ADR, or mark a spec ready, after a person clicks in Studio and confirms in a native dialog, or through `conclave accept` in a TTY. No bot process gets a tool, command or IPC channel that can do it.
- R-0003-6 MUST keep Studio's own state (event log, session ids, worktree map) in `.conclave/studio/`, ignored by git. Deleting it MUST lose no decision.
- R-0003-7 MUST run each bot that edits code in its own git worktree and branch, never in the PO's working tree.
- R-0003-8 MUST NOT open TCP sockets from Studio. Runtimes talk over stdio. The permission bridge uses a Unix domain socket under `.conclave/studio/`.

## Verify
```bash
! grep -rnE "reqwest|ureq|hyper|TcpStream|TcpListener" studio/src-tauri/src src 2>/dev/null
! grep -rnE "ws://|--listen" studio/src-tauri/src 2>/dev/null
! grep -rnE "@anthropic-ai/claude-agent-sdk|@openai/codex-sdk" studio/package.json 2>/dev/null
```

## Alternatives
- SwiftUI app: native look, but it can't link the Rust core without an FFI layer (UniFFI or swift-bridge). It would shell out to `conclave`, which breaks R-0003-1, and it rules out Linux later. Rejected.
- Electron: bundles Node and Chromium (~150 MB), and the core would still be a separate binary. Rejected.
- Agent SDK (TypeScript) in a Node sidecar: native message objects and a `canUseTool` callback, but it ships a Node runtime for features the CLI's stream-json already gives us. Rejected for v0.2.
- Codex SDK or `codex exec --json`: the docs point to the SDK for CI and automation, and both are one-shot. App-server gives approvals, resume and streaming deltas. Rejected.
- Interactive CLIs inside a pseudo-terminal: we would have to parse screen output. Rejected.
- Do nothing (the TUI stays the only UI): the TUI can't show many parallel bots or handoffs. Rejected by the user's v0.2 goal.

## Consequences
- Good: one Rust core for CLI, TUI and Studio. Lint and the acceptance lock behave the same everywhere.
- Good: Studio ships no models and no SDKs. It uses whatever version of `claude` and `codex` the user has installed.
- Bad: the stream-json and app-server schemas change between CLI releases. Studio pins tested versions and warns on unknown events instead of crashing.
- Bad: the core has to be split into lib and bin before any Studio code (SPEC-0004, task 1).
- Bad: macOS distribution needs signing and notarization (SPEC-0004, open question).
- Bad: bots use the login of the user's own CLIs. Both providers restrict subscription login in third-party products, so the README must say Studio is a local tool that runs the user's own CLIs, and must link each provider's policy.

## Out of scope
- Windows and Linux builds (Tauri allows them later; v0.2 is macOS only).
- Other runtimes such as Cursor, Gemini CLI or a direct API agent.
- A hosted or multi-user Studio. Everything runs on the PO's Mac.

## Open questions
- [x] 1. How do the bots authenticate with the model providers? → a) Use the login the user already has in their own `claude` and `codex` CLIs. Studio never touches credentials (PO decision, 2026-12-10)
- [ ] 2. How does a bot ask the PO before an "Asks you" action, such as `gh pr merge`?
  - a) A permission bridge: Claude gets `--permission-prompt-tool` pointing at a stdio MCP tool served by Studio, and Codex uses its native `requestApproval`. Both show up in the Decision inbox ★
  - b) No prompts in v0.2: per-role allowlists plus `--permission-prompts none`, and the PO does those actions by hand
- [ ] 3. What replaces the Sign in screen?
  - a) A setup screen: it checks that `claude` and `codex` are installed and logged in (Codex through app-server `account/read`), shows the login command for each one that is missing, and has a Retry button. Identity comes from `git config user.name/email`, and PRs go through the user's `gh` ★
  - b) Nothing. Drop the screen for v0.2, and show a missing CLI as a Blocked bot
  - c) GitHub OAuth, as in the design. Studio needs an OAuth app and network access
- [ ] 4. Where does the code live?
  - a) Same repo: `src/lib.rs` plus `studio/` (Tauri, with a React + TypeScript + Tailwind webview) ★
  - b) A new repo `giolabs/conclave-studio` that depends on a published `conclave` crate
