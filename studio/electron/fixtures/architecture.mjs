import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const specPath = "docs/specs/SPEC-0002-refund-approval.md";
const controller = "src/refunds/presentation/refunds.controller.ts";

export async function stageArchitectureRepo(repo) {
  const files = {
    "package.json": '{"dependencies":{"@nestjs/core":"*"}}',
    "tsconfig.json": '{"compilerOptions":{"strict":true}}',
    "nest-cli.json": '{"sourceRoot":"src"}',
    [controller]: "import { approveRefund } from '../application/approve-refund';\nexport const controller = approveRefund;\n",
    "src/refunds/application/approve-refund.ts": "import { Refund } from '../domain/refund';\nexport function approveRefund() { return new Refund(); }\n",
    "src/refunds/domain/refund.ts": "export class Refund {}\n",
    "docs/adr/ADR-0003-layers.md": `---
kind: adr
id: ADR-0003
status: accepted
version: 1.0.0
applies_to: ["src/refunds/**"]
---
# ADR-0003: Keep the application boundary

## Context
Refunds have a layered architecture.

## Decision
Adapters depend on the core layers.

## Rules
- R-0003-1 MUST keep Application independent of Infrastructure.

## Architecture rules
\`\`\`yaml
version: 1
rules:
  - id: R-0003-1
    from: application
    deny: [infrastructure]
\`\`\`
`,
    [specPath]: `---
kind: spec
id: SPEC-0002
type: feature
status: draft
adrs: [ADR-0003]
---
# SPEC-0002: Review and decide refunds

## Why
A team lead needs to review larger refunds.

## Scope
Refund decisions and the audit trail.

## Business rules
1. Keep the decision.

## Requirements
### Requirement: Refund approvals
A team lead can approve refunds.

#### Scenario: Approve a refund above the threshold
- **GIVEN** a refund above the approval threshold
- **WHEN** a team lead approves it
- **THEN** the decision is kept in the audit trail

## Tasks
1. Review the existing controller.
2. Add a refund store.

## Open questions

## Architecture changes
\`\`\`yaml
version: 1
tasks:
  T2:
    scenarios:
      - Approve a refund above the threshold
    add:
      - src/refunds/infrastructure/refund-store.ts
    change:
      - src/refunds/application/approve-refund.ts
    add_dependencies:
      - from: src/refunds/application/approve-refund.ts
        to: src/refunds/infrastructure/refund-store.ts
\`\`\`
`,
  };
  await Promise.all(Object.entries(files).map(async ([relative, text]) => {
    const path = join(repo, relative);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }));
  const log = join(repo, ".conclave/studio/events.jsonl");
  await mkdir(dirname(log), { recursive: true });
  await appendFile(log, JSON.stringify({ type: "handoff", from: "tech_lead", to: "po", artifact: "SPEC-0002",
    stage: "spec", note: null, at_ms: 1 }) + "\n");
  return {
    log,
    adr: join(repo, "docs/adr/ADR-0003-layers.md"),
    spec: join(repo, specPath),
    source: join(repo, controller),
    sourceText: files[controller],
    proposed: join(repo, "src/refunds/infrastructure/refund-store.ts"),
  };
}
