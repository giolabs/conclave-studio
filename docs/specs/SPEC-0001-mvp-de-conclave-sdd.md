---
kind: spec
id: SPEC-0001
type: feature           # feature | bug
status: draft           # draft | ready | done — no pasa a ready con preguntas abiertas o [?]
date: 2026-12-10
adrs: [ADR-0001]
---
# SPEC-0001: MVP de conclave-sdd

## Why
Los ingenieros que usan agentes no entienden los ADR y las specs que genera /team-leader-flow: son largos, mezclan lectores y dejan zonas grises. Necesitan documentos cortos, versionables y verificables, refinados en conjunto con el agente.

## Scope
- Binario `conclave`: init, scan, search, new, lint, accept, check, context, status, learn.
- Plugin de Claude Code `conclave-sdd`: skills init, adr, spec, sprint, check; hook de inicio de sesión; wrapper en `bin/`.
- Memoria local en árbol binario (`.conclave/memory.idx`), fuera de git.
- Templates de ADR, spec (feature o bug) y sprint, en español o inglés.

### Non-goals
- TUI de tablero con ratatui (en esta versión `status` imprime una tabla).
- Exportar a OpenSpec / Spec Kit / GSD y correr sus validadores.
- Windows, Cursor y Codex.

## Business rules
1. BR-1: Solo una persona puede pasar un documento a estado final, y solo si no tiene zonas grises.
2. BR-2: Un ADR aceptado queda en versión 1.0.0 y no se edita; un cambio de decisión es un ADR nuevo con `supersedes`.
3. BR-3: Todo supuesto del agente se marca con `[?]`; toda duda va en `## Open questions`.
4. BR-4: La memoria nunca sale de la máquina y siempre se puede regenerar desde los markdown.
5. BR-5: Los encabezados de los documentos quedan en inglés; la prosa sigue el idioma del config.

## Requirements
### Requirement: Grey zones block final status
The system SHALL refuse to move a document to its final status while it has open questions or `[?]` markers.

#### Scenario: ADR with an open question
- **GIVEN** un ADR en `proposed` con una pregunta sin tildar
- **WHEN** una persona corre `conclave accept ADR-0001`
- **THEN** el comando sale con código 1 y lista la pregunta con su número de línea

#### Scenario: Agent tries to accept
- **GIVEN** un ADR sin zonas grises
- **WHEN** se corre `conclave accept ADR-0001` sin terminal interactiva
- **THEN** el comando sale con error y el archivo no cambia

### Requirement: Verify commands enforce rules
The system SHALL run every command under `## Verify` of accepted ADRs and fail when one exits non-zero.

#### Scenario: Rule violated
- **GIVEN** un ADR aceptado con `! grep -rn "offset" src/api`
- **WHEN** alguien agrega `offset` en `src/api` y corre `conclave check`
- **THEN** el comando sale con código 1 y muestra la línea que viola la regla

### Requirement: Scoped context
The system SHALL list the non-superseded ADRs whose `applies_to` globs match given files, with their rules.

#### Scenario: File governed by an ADR
- **GIVEN** un ADR con `applies_to: ["src/api/**"]`
- **WHEN** se corre `conclave context src/api/orders.ts`
- **THEN** aparece ese ADR con sus reglas

## Tasks
1. Parser de markdown, templates, lint y memoria → verify: `cargo test`
2. CLI con `--json` en todos los comandos → verify: `cargo build --release`
3. Plugin (manifest, skills, hook, wrapper) → verify: `claude plugin validate .`
4. Prueba de punta a punta en un repo de prueba (init, new, lint, accept con y sin TTY, check, context) → verify: `bash scripts/e2e.sh`
5. Workflow de release con binarios para macOS y Linux → verify: tag `v0.1.0` publica 4 archivos `.tar.gz`

## Open questions
- [ ] ¿Qué repo de prueba usamos para llevar una feature real de punta a punta? (respuesta: "un repo testing"; falta cuál)
