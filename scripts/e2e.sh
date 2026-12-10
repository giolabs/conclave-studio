#!/usr/bin/env bash
# End-to-end test of the conclave binary in a throwaway repo. Exit 0 = all good.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B="${CONCLAVE_BIN:-$root/target/release/conclave}"
[ -x "$B" ] || cargo build --release --quiet --manifest-path "$root/Cargo.toml"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
cd "$t" && git init -q && mkdir -p src/api && echo '{}' > package.json && printf '# Reglas\n' > CLAUDE.md
echo 'export const list = (cursor) => cursor' > src/api/orders.ts
fail() { echo "FAIL: $*" >&2; exit 1; }

"$B" init --yes >/dev/null
grep -q 'stack = \["Node.js"\]' .conclave/config.toml || fail "stack not detected"
grep -qx '.conclave/memory.idx' .gitignore || fail "index not gitignored"
"$B" init --yes >/dev/null 2>&1 && fail "second init must refuse"

id="$("$B" --json new adr "Paginación por cursor" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
[ -f "$id" ] || fail "adr not created"
"$B" lint >/dev/null || fail "fresh adr must be structurally valid"
"$B" lint --strict >/dev/null && fail "fresh adr must have grey zones"

cat > "$id" <<'ADR'
---
kind: adr
id: ADR-0001
status: proposed
version: 0.1.0
applies_to: ["src/api/**"]
---
# ADR-0001: Paginación por cursor

## Context
- Hecho con fuente.
## Decision
Cursor opaco.
## Rules
- R-0001-1 MUST NOT usar offset en src/api.
## Verify
```bash
! grep -rn "offset" src/api
```
## Alternatives
- Offset: descartado.
## Consequences
- Malo: no hay salto a página N.
## Out of scope
- Panel interno.
## Open questions
- [x] Resuelta.
ADR
"$B" lint --strict "$id" >/dev/null || fail "filled adr must pass strict"
"$B" accept ADR-0001 </dev/null >/dev/null 2>&1 && fail "accept without tty must fail"
"$B" tui </dev/null >/dev/null 2>&1 && fail "tui without tty must fail"
grep -q '^status: proposed' "$id" || fail "file changed without tty"
"$B" --json context src/api/orders.ts | grep -q '"ADR-0001"' || fail "context must find ADR-0001"
"$B" --json search cursor | grep -q 'ADR-0001' || fail "search must find ADR-0001"

sed -i.bak 's/^status: proposed/status: accepted/' "$id" && rm -f "$id.bak"
"$B" check >/dev/null || fail "check must pass on clean code"
echo 'const offset = 1' >> src/api/orders.ts
"$B" check >/dev/null && fail "check must fail on violation"
echo "e2e OK"
