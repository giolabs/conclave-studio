# Conclave Studio

The macOS desktop app for conclave (ADR-0003, SPEC-0004) uses a shared React, TypeScript and Tailwind UI. The Tauri release app and the Electron development app both use the Rust desktop commands.

- `backend/` is the `conclave-studio` crate. The library holds the shared desktop commands, runtimes and board. The Tauri binary needs `--features app`. Electron launches the `conclave-studio-electron` Rust binary and exchanges JSON Lines over its standard streams.
- `frontend/src/` is the shared renderer. The Team Board reads `data/board.ts`; its desktop adapter uses the same Rust commands and events in both hosts. `npm run dev` in a plain browser shows sample data.
- `design/tokens.json` holds the variables of `conclave-studio.pen`. `npm run tokens` writes `src/tokens.css` from it; CI checks they match.

```bash
cd studio
npm ci
npm test && npm run build          # webview
npm run tauri dev                  # the app, against the repo given with --repo or picked on start
cargo test -p conclave-studio      # backend library
```

## Independent macOS builds

With dependencies installed, build each host from the `studio/` directory:

```bash
npm run tauri build -- --debug --bundles app
npm run electron:build
```

The Tauri command bundles a local debug app. Electron builds the renderer and its Rust executable; launch them with `npm run electron`.

## Electron development app

Electron runs the same Studio screens, including setup, live handoffs, the decision inbox, team and model settings, discovery and design. It opens its own data directory for recent projects and onboarding. Both apps read project data and bot turns from the repository. Use one app at a time when running bots or writing decisions in the same repository.

```bash
cd studio
npm ci
npm run electron:build
npm run electron
# Or open a repository directly:
npm run electron -- --repo /path/to/repo
```

`npm run electron:test` uses a temporary Git repository and a recorded Claude fixture. It checks the live board, document navigation, the native confirmation boundary and bot events without signing in to a provider. It also creates a new local project and walks Graphite Discovery through six document reviews using the real Rust permission bridge and a deterministic PM fixture. The same smoke follows Ready to plan into Roadmap, then opens a sprint backed by a real Markdown sprint document and task.

The Electron build shows the update UI in development mode. Signed in-app updates and DMG distribution continue through the Tauri release workflow.

## Studio sign-in

Onboarding can link an optional Studio identity using an existing OpenID provider that supports the OAuth device authorization grant for a **public/native** client. Configure a broker client for each button you enable. Configure that client to federate to the corresponding provider, GitHub or Google. The issuer’s discovery document and verification, device, token and UserInfo endpoints must share an HTTPS origin. The client needs the `openid profile` scopes.

| Provider button | Public build or process settings |
| --- | --- |
| GitHub | `CONCLAVE_GITHUB_ISSUER` and `CONCLAVE_GITHUB_CLIENT_ID` |
| Google | `CONCLAVE_GOOGLE_ISSUER` and `CONCLAVE_GOOGLE_CLIENT_ID` |

The browser handles consent. Rust keeps the device code in memory and uses the access token only to read UserInfo. Studio saves the linked profile in the local app-data directory. Repo access and bot runtime sign-in use the existing Git, GitHub CLI, Claude Code and Codex flows. Users can continue locally. The Electron smoke verifies the protocol against a deterministic provider fixture.

## Release

A `v*` tag builds one universal `Conclave-Studio-<version>-universal.dmg` on macOS. It is signed with a Developer ID Application certificate, notarized and stapled, and must pass `spctl` before it is attached to the GitHub release. For that the job needs these repository secrets. With none of them set, it builds `Conclave-Studio-<version>-universal-unsigned.dmg` with an ad-hoc signature and publishes the release as a pre-release: macOS then asks the user to allow the app under Privacy & Security on first launch. With only some of them set, the job fails.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate and key exported as `.p12`, in base64: `openssl base64 -A -in cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | The password set when exporting the `.p12` |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: <name> (<team id>)`, as `security find-identity -v -p codesigning` prints it |
| `APPLE_ID` | The Apple ID email used to notarize |
| `APPLE_PASSWORD` | An app-specific password for that Apple ID |
| `APPLE_TEAM_ID` | The Team ID from the Apple Developer membership page |

### In-app updates

Installed Studios check `latest.json` on the latest release at launch and once a day, and install a new version only when the PO clicks "Update and restart" (ADR-0004). The PO can also check right away with Help › "Check for updates…" or Conclave Studio › "Check for Updates…" in the app menu; that check ignores an earlier "Later" and says when Studio is up to date. The archive they download is signed with an update key, separate from the Apple certificate. Set it up once:

1. `cd studio && npx tauri signer generate -w ~/.tauri/conclave-studio.key` and choose a password. Keep the private key file out of the repo and back it up: without it, installed Studios can't be updated.
2. Put the public key it prints (the contents of `~/.tauri/conclave-studio.key.pub`) in `plugins.updater.pubkey` in `backend/tauri.conf.json`.
3. `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/conclave-studio.key` and `gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (it asks for the password).

Never generate the key again once a release is out: installed Studios trust only the public key they were built with, and refuse updates signed with any other. The release workflow fails when the two do not match.

Without `TAURI_SIGNING_PRIVATE_KEY` the release has no `latest.json` and installed Studios are not offered it. A pre-release is never offered.

With bots running, the PO picks "Update when they finish" (Studio waits until no bot runs) or "Stop them and update now" (their turns are kept and each can be continued). Before installing, Studio backs up its data folder (`~/Library/Application Support/uy.com.giolabs.conclave-studio`) to `backups/`, and keeps the last 3 backups. The layout of that folder is numbered in `data-version`; a change to it is a new migration in `backend/src/upgrade.rs`, with a test that starts from the data the previous release wrote.

Every release keeps a snapshot of what it leaves on disk in `backend/fixtures/upgrade/<tag>/`: the app data and a repository in the middle of the flow (an ADR waiting for the PO, tasks in code and review, a bot turn cut off by the app closing). `tests/upgrade.rs` checks that every earlier snapshot reads the same in the new build, so a release that changes how the bots work can't break a repository halfway through. Write the snapshot before tagging (the release fails without it):

```bash
UPDATE_UPGRADE_FIXTURE=v0.1.5 cargo test -p conclave-studio --test upgrade
```

On the first launch after an update, Studio reads the open repository back (board, team, models, bot turns) and shows the result before a bot starts.

Bots run the `claude` and `codex` CLIs the user already installed and signed in to. An app opened from Finder gets a minimal `PATH`, so Studio takes the `PATH` from the user's login shell at startup.

### Electron release channel on macOS

Electron has its own universal ZIP and channel assets on GitHub Releases. The release job uses the existing Apple Developer ID and Studio update-signing credentials. It publishes `electron-stable.json` and its detached Minisign signature with the ZIP. The manifest binds the release version, minimum supported version, ZIP URL, byte count and SHA-256. Rust validates the manifest against the public key bundled with Studio. Electron checks the ZIP against the signed manifest and hands it to the macOS updater for code-signature verification and restart.

Set the GitHub Actions variable `ELECTRON_MINIMUM_VERSION` to the oldest stable Electron version the release should allow. Leaving it empty uses `0.0.0`. The minimum must be at most the release version. Keep the minimum monotonic across signed releases. A previously verified minimum stays active offline; the mandatory screen offers retry and requires the user to start installation. Tauri keeps its own `latest.json` and its current update policy.

The first updater-capable Electron build has to be installed from the signed release ZIP. Local development builds and unsigned packages keep the updater disabled. Install both Rust macOS targets and use `bash studio/electron/package-macos.sh path/to/output` to exercise packaging locally. A notarized release requires the configured Apple credentials.
