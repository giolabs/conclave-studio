---
kind: spec
id: SPEC-0006
type: feature
status: draft
date: 2026-12-14
adrs: []
---
# SPEC-0006: Preview architecture changes before implementation

The Product Owner approved the initial v0.2 scope on 2026-12-14. The specification is pending the formal transition to `ready` in Conclave.

## Why

Studio v0.1 can identify a repository's stack during setup and show which documents and tasks a decision affects. During spec review, the PO and engineers need to see which parts of the codebase a task would change and whether its proposed dependencies follow the project's accepted ADRs.

## Scope

- Analyze one NestJS application written in TypeScript in a single repository. The supported layout is a layered modular monolith with source files under `src/<feature>/<layer>/`. The recognized layers are `presentation`, `application`, `domain` and `infrastructure`.
- Build the model locally from repository files. A TypeScript source file is a node, its relative path is its ID, and a resolvable static relative import or re-export creates a directed edge. Report files outside recognized layers as unclassified and unresolved internal references as incomplete analysis.
- Document allowed layer dependencies in an ADR with commands that `conclave check` can run. Studio and the verification command use the same rule evaluation for observed and proposed edges.
- Compare the current and proposed models in Studio. Show the components added or changed by each task and flag proposed dependencies that conflict with accepted ADR rules.
- Let the PO return a spec to the Tech Lead with a note and the selected conflict, or open a separate proposed ADR to reconsider the accepted rule.
- Use a Mermaid flowchart grouped by layer for the diagrams. Save the current and proposed views in fenced `mermaid` blocks in the spec when the reviewer chooses to attach them. `conclave arch` writes the current model to `.conclave/architecture.json` and prints its Mermaid source using the same model as Studio.

### Declaring proposed changes

A spec can include one fenced YAML block under `## Architecture changes`. Use `T<n>` to refer to the existing number in `## Tasks`. A task can declare files to add or change and dependency edges to add. Paths are relative to the repository root. Proposed edges can refer to files already present or to files added by any task in the same spec. A spec whose second task changes order placement could use this declaration.

```yaml
version: 1
tasks:
  T2:
    add:
      - src/orders/infrastructure/order-store.ts
    change:
      - src/orders/application/place-order.ts
    add_dependencies:
      - from: src/orders/application/place-order.ts
        to: src/orders/infrastructure/order-store.ts
```

The block is optional. Tasks without declarations still work in the board and have no declared architecture changes. Studio reports malformed blocks, unknown task numbers and unresolved paths with the relevant task or path. It shows the current diagram and withholds the proposed diagram until the input is valid.

### Non-goals

- Additional stacks or architecture patterns, NestJS workspaces with multiple applications, and automatic inference of layers from arbitrary folder names.
- Resolving TypeScript path aliases or dynamic imports, modeling third-party packages, or extracting individual endpoints and entities from source files.
- Previewing file deletions, renames or removed dependency edges in v0.2.
- Runtime tracing and architecture discovery from deployed services.
- Automated code changes or fixes for architecture violations.
- Pull request and CI tracking, and a workspace with several repositories open together. These are later roadmap items.

## Business rules

1. BR-1. Model the current repository using local static analysis. Make incomplete or unsupported analysis visible.
2. BR-2. Show which components and dependencies are present in the code and which are proposed by the spec. Opening a preview leaves the repository source files as they were.
3. BR-3. Attribute a flagged dependency to the accepted ADR rule it conflicts with. The same rule must be verifiable through `conclave check` once the dependency exists in code.

## Requirements

### Requirement: Show the current architecture

The system SHALL map layers, modules and their dependencies in a supported repository and show the resulting diagram in Studio.

#### Scenario: Review a layered NestJS application

- **GIVEN** a NestJS application where `src/orders/presentation/orders.controller.ts` imports `src/orders/application/place-order.ts` via a relative path
- **WHEN** the reviewer opens the architecture view
- **THEN** the view shows both files in their layers and the dependency from presentation to application

#### Scenario: A project is outside the supported layout

- **GIVEN** a repository with no supported NestJS application
- **WHEN** the reviewer opens the architecture view
- **THEN** Studio explains the supported layout and shows that analysis is unavailable

### Requirement: Preview a spec against accepted rules

The system SHALL show the changes declared by a spec, identify the tasks that propose them and flag conflicts with accepted dependency rules before implementation.

#### Scenario: A proposed dependency crosses a forbidden layer boundary

- **GIVEN** an accepted ADR forbids dependencies from application to infrastructure and task `T2` declares the files and edge in the example above
- **WHEN** the reviewer compares the current and proposed diagrams
- **THEN** the proposed view marks the adapter as added, the use case as changed, and the edge as conflicting, with the task number and ADR rule ID

#### Scenario: A declaration refers to a missing task

- **GIVEN** a spec whose architecture block still refers to `T2` after task 2 was deleted
- **WHEN** the reviewer opens the preview
- **THEN** Studio shows the current view and reports that `T2` needs to be corrected before it can render the proposed view

### Requirement: Decide how to handle a conflict

The system SHALL let a reviewer choose whether to revise the spec or open a separate ADR proposal for a proposed dependency that conflicts with an accepted rule.

#### Scenario: Return the spec to the Tech Lead

- **GIVEN** a draft spec held by the PO and a selected proposed dependency that conflicts with an accepted ADR rule
- **WHEN** the reviewer sends a change request with a note
- **THEN** Studio hands the spec back to the Tech Lead and records the note, task, dependency and rule in the handoff log

#### Scenario: Propose revising an accepted rule

- **GIVEN** a selected proposed dependency that conflicts with an accepted ADR rule
- **WHEN** the reviewer starts a revision proposal
- **THEN** Studio opens a separate proposed ADR linked to the spec and the accepted ADR, with the conflict recorded as context
- **AND** the accepted ADR continues to govern the preview during review

### Requirement: Share the model and diagram

The system SHALL expose the current model through the CLI and let reviewers save a spec diagram for review in Git.

#### Scenario: Use the model in the CLI and Studio

- **GIVEN** a supported repository
- **WHEN** an engineer runs `conclave arch` and opens the same repository in Studio
- **THEN** the CLI writes `.conclave/architecture.json` and prints Mermaid source whose current layers and dependencies match the Studio view

#### Scenario: Attach the preview to a spec

- **GIVEN** a spec with a current and proposed architecture preview
- **WHEN** a reviewer saves the diagram for the spec
- **THEN** the spec contains separate current and proposed Mermaid blocks that can be reviewed in the Markdown diff

## Tasks

1. Define the architecture model and implement static analysis for a single layered NestJS application → verify with a fixture that covers relative imports, re-exports, incomplete analysis and an unsupported layout.
2. Define how ADR rules describe allowed dependencies and implement their checks → verify with matching allowed and forbidden dependency fixtures.
3. Parse and validate the versioned YAML declarations and apply them to the current model → verify with a spec fixture that introduces a forbidden dependency and a fixture that references a missing task.
4. Add the current and proposed views in Studio and save the Mermaid blocks to the spec → verify that the reviewer can trace a proposed change to its task and rule both in Studio and in the saved diagram.
5. Add `conclave arch` → verify that its JSON and Mermaid output describe the same current model as Studio for a shared fixture.
6. Add conflict review actions in Studio → verify that Electron records the handoff and opens a separate ADR proposal while the accepted rule still applies.

## Open questions

- [x] Which stack and pattern come first? One TypeScript NestJS application organized as a layered modular monolith. A fixed folder layout and static relative imports make the first model testable with small fixtures.
- [x] How does a spec declare changes by task? One optional, versioned YAML block keyed by the existing task numbers. The declaration lives in the same diff as the task and preserves the current task format.
- [x] Which diagram format will v0.2 export? Mermaid flowcharts stored in the spec as Markdown fences. Reviewers can inspect the source in Git, and the CLI can emit the current diagram as plain text.

## Declaration examples

To link a requirement scenario to a task, add its exact heading text (without `Scenario:`) to the task's optional `scenarios` list. For example, inside the `Architecture changes` block:

```yaml
version: 1
tasks:
  T2:
    scenarios: [Place an order]
    change: [src/orders/application/place-order.ts]
    add_dependencies:
      - from: src/orders/application/place-order.ts
        to: src/orders/infrastructure/order-store.ts
```

Add a fenced YAML block under `## Architecture rules` in the ADR. Each rule references an ID already listed under `## Rules`. `allow` lists the permitted target layers, while `deny` lists forbidden targets. Use exactly one on each rule. The ADR's `applies_to` globs match the importing file.

```yaml
version: 1
rules:
  - id: R-0001-1
    from: application
    deny: [infrastructure]
```

The preview evaluates accepted ADRs. After implementation, `conclave check ADR-0001` evaluates the same policy against the observed imports. `conclave arch --check ADR-0001` runs only that ADR's architecture check. Running `conclave arch` writes the current file graph to `.conclave/architecture.json` and prints its Mermaid diagram. The **Attach diagrams to spec** action replaces the previous generated diagram blocks when run again.
