#!/usr/bin/env bash
# End-to-end test of the conclave binary in a throwaway repo. Exit 0 = all good.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B="${CONCLAVE_BIN:-$root/target/release/conclave}"
[ -x "$B" ] || cargo build --release --quiet --manifest-path "$root/Cargo.toml"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
cd "$t" && git init -q && mkdir -p src/api && echo '{}' > package.json && printf '# Rules\n' > CLAUDE.md
echo 'export const list = (cursor) => cursor' > src/api/orders.ts
fail() { echo "FAIL: $*" >&2; exit 1; }

"$B" init --yes >/dev/null
grep -q 'stack = \["Node.js"\]' .conclave/config.toml || fail "stack not detected"
grep -qx '.conclave/memory.idx' .gitignore || fail "index not gitignored"
"$B" init --yes >/dev/null 2>&1 && fail "second init must refuse"

id="$("$B" --json new adr "Cursor pagination" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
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
# ADR-0001: Cursor pagination

## Context
- Fact with a source.
## Decision
Opaque cursor.
## Rules
- R-0001-1 MUST NOT use offset in src/api.
## Verify
```bash
! grep -rn "offset" src/api
```
## Alternatives
- Offset: rejected.
## Consequences
- Bad: no jumping to page N.
## Out of scope
- Internal dashboard.
## Open questions
- [x] Resolved.
ADR
"$B" lint --strict "$id" >/dev/null || fail "filled adr must pass strict"
"$B" accept ADR-0001 </dev/null >/dev/null 2>&1 && fail "accept without tty must fail"
"$B" tui </dev/null >/dev/null 2>&1 && fail "tui without tty must fail"
grep -q '^status: proposed' "$id" || fail "file changed without tty"
"$B" --json context src/api/orders.ts | grep '"ADR-0001"' >/dev/null || fail "context must find ADR-0001"
"$B" --json search cursor | grep 'ADR-0001' >/dev/null || fail "search must find ADR-0001"

sed -i.bak 's/^status: proposed/status: accepted/' "$id" && rm -f "$id.bak"
"$B" check >/dev/null || fail "check must pass on clean code"
echo 'const offset = 1' >> src/api/orders.ts
"$B" check >/dev/null && fail "check must fail on violation"

# check <ID> (SPEC-0004 task 3): one ADR, whatever its status
one="$("$B" --json check adr-0001 || true)"
grep -q '"code": 1' <<<"$one" || fail "check ADR-0001 must report the failing command"
sed -i.bak 's/^status: accepted/status: proposed/' "$id" && rm -f "$id.bak"
"$B" check >/dev/null || fail "check without id must skip proposed ADRs"
"$B" check ADR-0001 >/dev/null && fail "check ADR-0001 must run a proposed ADR"
code=0; "$B" check ADR-0099 >/dev/null 2>&1 || code=$?
[ "$code" -eq 2 ] || fail "check of an unknown id must be an error, got $code"
"$B" check ADR-0001 --all >/dev/null 2>&1 && fail "check <ID> --all must be refused"
sed -i.bak 's/^status: proposed/status: accepted/' "$id" && rm -f "$id.bak"

# export (ADR-0002): grey zones block, all-or-nothing, never overwrite
sp="$("$B" --json new spec "Order list" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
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
# SPEC-0001: Order list

## Why
Customers cannot find their old orders and call support to ask for them.
## Scope
- Cursor-paginated list.
## Business rules
1. BR-1: A customer only sees their own orders.
## Requirements
### Requirement: Paginated list
The system SHALL list orders by cursor.

#### Scenario: Next page
- **GIVEN** 30 orders
- **WHEN** they ask for the second page
- **THEN** they get 10 orders
## Tasks
1. Endpoint → verify: `npm test`
## Open questions
SPEC
"$B" export SPEC-0001 --to openspec --dry-run >/dev/null || fail "dry-run must validate"
[ -d openspec ] && fail "dry-run must not write"
for fw in openspec spec-kit gsd; do "$B" --json export SPEC-0001 --to "$fw" | grep '"written": true' >/dev/null || fail "export to $fw"; done
[ -f openspec/changes/spec-0001-order-list/specs/order-list/spec.md ] || fail "openspec layout"
[ -f specs/001-order-list/research.md ] || fail "spec-kit layout"
grep -q 'R-0001-1' .planning/phases/01-order-list/01-SPEC.md || fail "gsd must carry ADR rules"
"$B" export SPEC-0001 --to gsd >/dev/null && fail "re-export without --force must fail"
"$B" export SPEC-0001 --to gsd --force >/dev/null || fail "re-export with --force"
echo mine > specs/001-order-list/tasks.md
"$B" export SPEC-0001 --to spec-kit --force >/dev/null && fail "must not overwrite a foreign file"
grep -qx mine specs/001-order-list/tasks.md || fail "foreign file changed"

# backward compatibility: English is the default, `lang = "es"` still renders Spanish guidance
grep -q '^lang = "en"' .conclave/config.toml || fail "default lang must be en"
"$B" init --yes --force --lang es >/dev/null || fail "init --lang es"
es="$("$B" --json new adr "Decisión en español" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
grep -q 'Hecho que fuerza la decisión' "$es" || fail "lang es must use the Spanish template"
"$B" lint "$es" >/dev/null || fail "spanish adr must be structurally valid"

# idea kind: docs/ideas/IDEA-NNNN, both languages, lint and accept guard
idea="$("$B" --json new idea "Offline mode" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
case "$idea" in docs/ideas/IDEA-0001-offline-mode.md) ;; *) fail "idea path: $idea" ;; esac
grep -q 'Qué duele hoy' "$idea" || fail "lang es must use the Spanish idea template"
"$B" lint "$idea" >/dev/null || fail "fresh idea must be structurally valid"
"$B" lint --strict "$idea" >/dev/null && fail "fresh idea must have grey zones"
"$B" accept IDEA-0001 </dev/null >/dev/null 2>&1 && fail "accept idea without tty must fail"
"$B" --json status | grep '"kind": "idea"' >/dev/null || fail "status must list ideas"
"$B" init --yes --force --lang en >/dev/null || fail "init --lang en"
idea2="$("$B" --json new idea "Dark mode" | python3 -c 'import json,sys;print(json.load(sys.stdin)["path"])')"
grep -q 'What hurts today' "$idea2" || fail "lang en must use the English idea template"
echo "e2e OK"
