# Conclave Studio

[Product README](../README.md) · [README en español](../README.es.md)

From v0.2.0, Conclave Studio for macOS ships as Electron. The React, TypeScript and Tailwind renderer uses the Rust backend over JSON Lines. Git projects and bot sessions continue to live in their original repositories.

- `backend/` contains the Rust commands, runtimes and board.
- `frontend/src/` contains the renderer. `npm run dev` serves the browser preview with sample data.
- `electron/` contains the desktop host, its packaging and the signed updater. The Graphite app icon is in `electron/assets/`. The packager verifies that the bundle uses the icon declared in `package.json`.
- `design/tokens.json` contains the Pencil design tokens. `npm run tokens` updates `frontend/src/tokens.css`.

```bash
cd studio
npm ci
npm start
npm start -- --repo /path/to/repo
npm test
npm run electron:test
```

`npm start` builds the renderer and Rust executable before opening Electron. The smoke suite exercises a real Git repository, native dialog responses, bot events, Discovery, Architecture Preview, the file explorer and the signed update flow with local fixtures.

### Moving from v0.1.x

Quit the previous app, download the v0.2.0 DMG from GitHub Releases and drag Conclave Studio into Applications. The Tauri updater cannot install the Electron release. On the first packaged launch, Studio copies the recent repositories and onboarding state into Electron’s profile. When an Electron pilot profile exists, Studio imports that profile first. It leaves the original profiles and repositories in place. Renderer preferences such as theme and language can be set again in Electron.

The legacy Tauri source and the release-signing CLI are still in the repo. The release and desktop CI build Electron.

## Studio sign-in

Onboarding can link an optional Studio identity using an existing OpenID provider that supports the OAuth device authorization grant for a **public/native** client. Configure a broker client for each button you enable. Configure that client to federate to the corresponding provider, GitHub or Google. The issuer’s discovery document and verification, device, token and UserInfo endpoints must share an HTTPS origin. The client needs the `openid profile` scopes.

| Provider button | Public build or process settings |
| --- | --- |
| GitHub | `CONCLAVE_GITHUB_ISSUER` and `CONCLAVE_GITHUB_CLIENT_ID` |
| Google | `CONCLAVE_GOOGLE_ISSUER` and `CONCLAVE_GOOGLE_CLIENT_ID` |

For a signed release, set the four public settings above as GitHub Actions repository variables. Each provider can be enabled independently by setting both variables for that button. Keep the upstream OAuth client secrets in the identity provider. Configure the tenant's provider consent screens using the finalized Privacy and Terms URLs after review. The app reads the issuer's discovery document and expects Device Authorization and UserInfo for each public client.

The browser handles consent. Rust keeps the device code in memory and uses the access token only to read UserInfo. Studio saves the linked profile in the local app-data directory. Repo access and bot runtime sign-in use the existing Git, GitHub CLI, Claude Code and Codex flows. Users can continue locally. The Electron smoke verifies the protocol against a deterministic provider fixture.

## Release

A `v*` tag builds `Conclave-Studio-<version>-universal.dmg` for Apple Silicon and Intel. A stable release requires a Developer ID Application certificate, notarization, and the Studio updater signing key. With no Apple signing secrets, the workflow produces an ad-hoc signed DMG and publishes it as a pre-release. With only some Apple secrets configured, it fails.

If the release workflow needs a fix after a tag was pushed, merge the workflow fix into `main` and run `gh workflow run release.yml --ref main -f tag=vX.Y.Z`. This runs the updated workflow while building and publishing the source already pinned by that tag.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | The Developer ID Application certificate and key exported as `.p12`, in base64: `openssl base64 -A -in cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | The password set when exporting the `.p12` |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: <name> (<team id>)`, as `security find-identity -v -p codesigning` prints it |
| `APPLE_ID` | The Apple ID email used to notarize |
| `APPLE_PASSWORD` | An app-specific password for that Apple ID |
| `APPLE_TEAM_ID` | The Team ID from the Apple Developer membership page |

### In-app updates

Stable releases ship an update ZIP with a signed `electron-stable.json` manifest. The manifest binds the release version, the minimum supported version and the SHA-256 and byte count of the ZIP. Rust verifies the detached Minisign signature, and macOS validates the downloaded app’s code signature before restarting Studio. Before installing, Studio backs up its Electron app data and keeps the latest three backups.

The workflow uses the existing `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets to sign the Electron manifest. The Rust verifier reads the public key from `backend/tauri.conf.json`. Keep the existing key pair for subsequent releases. The environment variable `ELECTRON_MINIMUM_VERSION` in GitHub Actions comes from the repository variable of the same name. It defaults to `0.0.0` and must be at most the release version. Keep it monotonic. A verified minimum remains active offline.

To package locally, install both Rust macOS targets, run `npm ci` in `studio/`, then run `npm run package:mac -- /path/to/output`. An ordinary local package uses an ad-hoc signature and has updates disabled.

Every release keeps an upgrade snapshot under `backend/fixtures/upgrade/<tag>/`. Generate it before tagging:

```bash
UPDATE_UPGRADE_FIXTURE=v0.2.2 cargo test --locked -p conclave-studio --test upgrade
```
