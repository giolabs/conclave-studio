## What

<!-- What changes for users or contributors, in a few lines. Link the issue, ADR or spec it implements. -->

## How

<!-- The main code changes, and anything a reviewer should look at first. -->

## Checks

- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace`
- [ ] `bash scripts/e2e.sh` and `bash scripts/install-test.sh`
- [ ] `conclave check --all`
- [ ] Studio changes: `cd studio && npx tsc --noEmit && npx vitest run`
- [ ] Screenshots, light and dark, for UI changes
