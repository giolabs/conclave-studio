# Codex app-server fixtures

Each `.jsonl` file is the stdout of one `codex app-server` connection over stdio, one JSON-RPC message per line. The adapter tests in `src/codex_adapter.rs` replay them.

The messages follow the schema pinned in `../../schema/codex-<version>/` (from `codex app-server generate-json-schema`, see `scripts/gen-codex-protocol.py`) and keep only the fields the adapter reads plus a few neighbours. When the pin moves, re-run the script and check these fixtures against the new schema.
