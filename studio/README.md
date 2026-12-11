# Conclave Studio

The macOS desktop app for conclave (ADR-0003, SPEC-0004): a Tauri 2 shell around the conclave core, with a React + TypeScript + Tailwind webview.

- `src-tauri/` is the `conclave-studio` crate. The library (runtimes, `BotEvent`, pipeline, board) builds and tests on any platform; the app binary needs `--features app`.
- `src/` is the webview. Outside Tauri (`npm run dev` in a browser) it shows a sample board.
- `design/tokens.json` holds the variables of `conclave-studio.pen`. `npm run tokens` writes `src/tokens.css` from it; CI checks they match.

```bash
cd studio
npm ci
npm test && npm run build          # webview
npm run tauri dev                  # the app, against the repo given with --repo or picked on start
cargo test -p conclave-studio      # backend library
```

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

Bots run the `claude` and `codex` CLIs the user already installed and signed in to. An app opened from Finder gets a minimal `PATH`, so Studio takes the `PATH` from the user's login shell at startup.
