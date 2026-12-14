# Contributing to Conclave Studio

Thanks for helping. Conclave Studio is built the way it asks you to build: decisions are ADRs in `docs/adr/`, features are specs in `docs/specs/`, and nothing grey goes in without being written down first.

## Before you start

- **Bugs**: open an issue with the bug template. Small, obvious fixes can go straight to a pull request.
- **Features and larger changes**: open a feature request first. If it changes an architectural rule, it needs an ADR (`conclave adr new` or `/conclave:adr`); if it adds behavior, a spec. The maintainer accepts ADRs; a pull request that contradicts an accepted ADR will not be merged until the ADR changes.
- Check the [roadmap](README.md#roadmap) to see where the project is going.

## Set up

You need Rust (stable), Node.js 22 and, for the desktop app, macOS with Xcode command line tools.

```bash
cargo build                                 # the conclave CLI
claude --plugin-dir .                       # try the plugin in Claude Code
cd studio && npm ci && npm run tauri dev    # the desktop app
```

In a browser, `cd studio && npm run dev` shows the app on sample data, with no Tauri needed. `studio/README.md` has the details.

## Rules for code

- **English everywhere** in the repo: code, comments, CLI messages, docs, commits and pull requests. Spanish is a supported *document* language (`lang = "es"` templates) and must keep working.
- **Template headings stay in English**: OpenSpec and Spec Kit parse them.
- **No network in the binary** (ADR-0001): the `conclave` CLI never calls out.
- Before touching `src/`, `bin/`, `skills/` or `hooks/`, run `conclave context <files>` and follow the rules it lists.
- Don't swallow errors: propagate them with context or handle them explicitly. Keep functions under 60 lines. CI runs sloplens on every pull request.
- Studio UI text goes through `t()`, with a Spanish entry in `studio/frontend/src/lib/i18n.es.ts`. UI changes follow the designs in `conclave-studio.pen`, in light and dark.

## Check your change

```bash
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
bash scripts/e2e.sh && bash scripts/install-test.sh
conclave check --all
cd studio && npx tsc --noEmit && npx vitest run   # when Studio changed
```

## Pull requests

- Branch from `main`, keep one topic per pull request, and fill in the template.
- Every pull request is reviewed and approved by the maintainer (see `.github/CODEOWNERS`) and needs green CI before it merges. Pull requests are squash-merged, so the title becomes the commit message: write it as an imperative sentence in English ("Add …", "Fix …").
- By contributing you agree that your work is released under the [MIT License](LICENSE).

## Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Security issues go through [SECURITY.md](SECURITY.md), never a public issue.
