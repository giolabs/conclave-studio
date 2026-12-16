---
kind: adr
id: ADR-0002
status: accepted
version: 1.0.0
date: 2026-12-01
deciders: [po]
applies_to: ["src/**"]
supersedes: []
specs: [SPEC-0001]
accepted: 2026-12-02
---
# ADR-0002: Totals are computed on the server

## Context
- Prices change.

## Decision
The server computes totals.

## Rules
- R-0002-1 MUST compute totals on the server.

## Verify
```bash
true
```

## Alternatives
- Do nothing: rejected.

## Consequences
- Bad: one more request.

## Out of scope
- Taxes.

## Open questions
- [x] 1. Round per line? a) yes (PO, 2026-12-02)
