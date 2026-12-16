---
kind: adr
id: ADR-0001
status: proposed
version: 0.1.0
date: 2026-12-01
deciders: [po]
applies_to: ["src/checkout/**"]
supersedes: []
specs: []
---
# ADR-0001: Guest sessions live in a signed cookie

## Context
- Checkout needs a cart without an account.

## Decision
We keep guest carts in a signed cookie.

## Rules
- R-0001-1 MUST sign the cookie.

## Verify
```bash
true
```

## Alternatives
- Do nothing: rejected.

## Consequences
- Bad: cookie size limit.

## Out of scope
- Accounts.

## Open questions
- [ ] 1. How long does a guest cart live? a) 7 days b) 30 days
