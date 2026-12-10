# Claude Code stream-json fixtures

Each `.jsonl` file is the stdout of one `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages` run, one message per line. The adapter tests in `src/claude_adapter.rs` replay them.

The first fixtures follow the message shapes in the Claude Code docs (headless mode and the Agent SDK message types, read 2026-12-10) and keep only the fields the adapter reads plus a few neighbours. To replace one with a real recording, run a bot turn on a dev machine and keep stdout:

```bash
echo '{"type":"user","message":{"role":"user","content":[{"type":"text","text":"Fix the token check in src/auth.rs and run cargo test auth"}]}}' \
  | claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages > edit-file.jsonl
```

Remove anything private (paths, file contents) before committing it.
