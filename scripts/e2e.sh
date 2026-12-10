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

# export (ADR-0002): grey zones block, all-or-nothing, never overwrite
sp="$("$B" --json new spec "Listado de pedidos" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
"$B" export SPEC-0001 >/dev/null 2>&1 && fail "export without framework must ask for --to"
"$B" export SPEC-0001 --to gsd >/dev/null && fail "export with grey zones must fail"
[ -d .planning ] && fail "failed export must not write"
cat > "$sp" <<'SPEC'
---
kind: spec
id: SPEC-0001
type: feature
status: draft
adrs: [ADR-0001]
---
# SPEC-0001: Listado de pedidos

## Why
Los clientes no encuentran sus pedidos viejos y llaman a soporte para pedirlos.
## Scope
- Listado paginado por cursor.
## Business rules
1. BR-1: Un cliente solo ve sus pedidos.
## Requirements
### Requirement: Paginated list
The system SHALL list orders by cursor.

#### Scenario: Next page
- **GIVEN** 30 pedidos
- **WHEN** pide la segunda página
- **THEN** recibe 10 pedidos
## Tasks
1. Endpoint → verify: `npm test`
## Open questions
SPEC
"$B" export SPEC-0001 --to openspec --dry-run >/dev/null || fail "dry-run must validate"
[ -d openspec ] && fail "dry-run must not write"
for fw in openspec spec-kit gsd; do "$B" --json export SPEC-0001 --to "$fw" | grep -q '"written": true' || fail "export to $fw"; done
[ -f openspec/changes/spec-0001-listado-de-pedidos/specs/listado-de-pedidos/spec.md ] || fail "openspec layout"
[ -f specs/001-listado-de-pedidos/research.md ] || fail "spec-kit layout"
grep -q 'R-0001-1' .planning/phases/01-listado-de-pedidos/01-SPEC.md || fail "gsd must carry ADR rules"
"$B" export SPEC-0001 --to gsd >/dev/null && fail "re-export without --force must fail"
"$B" export SPEC-0001 --to gsd --force >/dev/null || fail "re-export with --force"
echo mine > specs/001-listado-de-pedidos/tasks.md
"$B" export SPEC-0001 --to spec-kit --force >/dev/null && fail "must not overwrite a foreign file"
grep -qx mine specs/001-listado-de-pedidos/tasks.md || fail "foreign file changed"
echo "e2e OK"
