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
