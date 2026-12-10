---
name: sprint
description: Build a sprint from specs in ready status, with a goal, capacity, order and risks. Use with "/conclave-sdd:sprint", "plan the sprint", "what goes into the sprint" (also in Spanish: "armá el sprint", "planificá el sprint").
argument-hint: "[name or dates]"
---

# Sprint

A sprint is an ordered list of `ready` specs that fits the team's capacity. It is not a new requirements document.

1. `conclave --json status`: specs by status. Only `ready` specs with no errors go in.
   - If the user wants to add a `draft` spec, offer to refine it first with `/conclave-sdd:spec`.
2. Ask in ONE batch (AskUserQuestion): dates, capacity (points or person-days), the sprint goal in one sentence, and who takes what in team mode.
3. `conclave --json new sprint "<name>"` and fill in: Goal, the Specs table in priority order with estimate and owner, Risks (dependencies between specs, pending ADRs, unresolved questions).
4. If the sum of estimates exceeds capacity, say so and propose what to drop. Do not adjust estimates to make it fit.
5. `conclave --json lint --strict <file>` until it passes. To activate it: `conclave accept SPRINT-NNNN` in the user's terminal.
