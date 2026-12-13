---
kind: adr
id: ADR-0004
status: accepted  # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 1.0.0  # semver while proposed; accepting sets 1.0.0 and freezes it
date: 2026-12-12
deciders: [lucasgio]
applies_to: ["studio/src-tauri/**", ".github/workflows/release.yml"]
supersedes: []
specs: []
accepted: 2026-12-13
---
# ADR-0004: Conclave Studio updates itself from signed GitHub releases

## Context
- Today a new version means downloading the dmg by hand. Studio's own data lives in the app data folder (`repos.txt`, `onboarding-done`, `closed`), the webview's localStorage and each repo's `.conclave/`; none of it has a version number or a backup (`studio/src-tauri/src/{projects,onboarding}.rs`).
- Users of builds before the onboarding (0.1.1) who finish it without ticking "import" lose their recent projects list (`onboarding::finish`).
- `tauri-plugin-updater` 2.14.1 checks a static `latest.json`, downloads `<app>.app.tar.gz`, checks its minisign signature against the `pubkey` built into the app, and replaces the bundle. `createUpdaterArtifacts` makes `tauri build` write the archive and its `.sig` when `TAURI_SIGNING_PRIVATE_KEY` is set (v2.tauri.app/plugin/updater, read 2026-12-12).
- R-0003-8 forbids TCP sockets from Studio. The updater needs one HTTPS client. The repo is public since 2026-12-12, so release assets download without a token.

## Decision
Studio checks `latest.json` on the latest GitHub release at launch and once a day, and installs a release only after the PO asks for it, its signature matches the key built into the app, and the data folder was backed up. This is the one exception to R-0003-8: the updater is the only network client in Studio.

## Rules
- R-0004-1 MUST make network requests only through `tauri-plugin-updater`, and only to `https://github.com/giolabs/conclave-studio/releases/latest/download/latest.json` and the assets it names. No other code in Studio opens a connection.
- R-0004-2 MUST install only after a click in Studio ("Update and restart", or "Install when I quit"). Checking is automatic; installing never is.
- R-0004-3 MUST back up the app data folder to `backups/` before installing and before a data migration, and keep the last 3 backups.
- R-0004-4 MUST number the data folder's layout in `data-version` and change it only through numbered migrations in `upgrade.rs`, each tested from data the previous release wrote. A build MUST NOT touch a layout newer than its own.
- R-0004-5 MUST NOT cut off a bot's turn unless the PO chooses to. With bots running, the PO picks "Update when they finish" (Studio waits until no bot runs) or "Stop them and update now" (turns are kept and each bot can be continued).
- R-0004-7 MUST keep a snapshot of what each release leaves on disk in `studio/src-tauri/fixtures/upgrade/<tag>/` (app data plus a repository in the middle of the flow), and `tests/upgrade.rs` MUST pass for every earlier snapshot: same board columns and holders, same team definitions and models, same remembered projects, cut-off turns still continuable. A release is not tagged without its own snapshot.
- R-0004-8 MUST read the open repository back (board, team, models, bot turns) on the first launch after an update, and show the PO the result before a bot is started.
- R-0004-6 MUST keep the private update key only in the `TAURI_SIGNING_PRIVATE_KEY` repository secret. The public key goes in `tauri.conf.json`.

## Verify
```bash
! grep -rnE "reqwest|ureq|hyper|TcpStream|TcpListener" studio/src-tauri/src
[ "$(grep -o 'https://[^"]*' studio/src-tauri/tauri.conf.json | grep -vc '^https://schema.tauri.app/')" = "1" ]
grep -q 'releases/latest/download/latest.json' studio/src-tauri/tauri.conf.json
grep -q 'secrets.TAURI_SIGNING_PRIVATE_KEY }}' .github/workflows/release.yml
cargo test -q -p conclave-studio --lib upgrade
cargo test -q -p conclave-studio --test upgrade
grep -q 'fixtures/upgrade/\${GITHUB_REF_NAME}' .github/workflows/release.yml
```

## Alternatives
- Do nothing (download the dmg by hand): every release depends on the PO noticing it, and nothing protects the data across versions. Rejected.
- Only tell the PO that a release exists and open its download page: no key to manage, but still a manual install. Rejected by the PO (2026-12-12).
- Sparkle: the standard macOS updater, but it is Objective-C, needs its own appcast and EdDSA tooling, and does not know Tauri's bundle layout. Rejected.
- Homebrew cask: needs a tap repo and Homebrew on the PO's Mac, and does not back up Studio's data. Kept as a possible extra install path, not as the updater.

## Consequences
- Good: one click to update; the data folder is backed up and migrated by tested code, so an update loses nothing.
- Good: a release that changes how bots work cannot silently break a repository in the middle of the flow: the snapshots of every earlier release must still read the same, or the release adds a migration and says so.
- Good: a tampered download is refused, because the signature is checked with a key that is not in the repo.
- Bad: Studio now makes network requests, one a day. A PO offline just sees no update.
- Bad: losing the private key means no build can update the installed ones; the PO would ship a release with a new key that users install by hand once.
- Bad: every release adds a snapshot to the repo (a few KB) and must keep the older ones passing.
- Bad: 0.1.4 and older have no updater: the first release with it is installed by hand once.

## Out of scope
- Updating the `claude` and `codex` CLIs (the Requirements screen does that) and the Claude Code plugin (`claude plugin update`).
- Beta or nightly channels, and rolling back from inside Studio (the backups make a manual rollback possible).

## Open questions
- [x] 1. Should Studio install updates itself or only point to the download? → a) Install itself, after a click, with a backup and versioned migrations (PO decision, 2026-12-12)
- [x] 2. What has to hold after an update that changes how the bots work? → a) The bots' flow continues where it was and the new feature works: snapshots per release, a read-back on first launch, and no turn cut off without the PO choosing it (PO, 2026-12-12)
