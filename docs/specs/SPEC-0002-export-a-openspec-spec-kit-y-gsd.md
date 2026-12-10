---
kind: spec
id: SPEC-0002
type: feature           # feature | bug
status: draft           # draft | ready | done — no pasa a ready con preguntas abiertas o [?]
date: 2026-12-10
adrs: [ADR-0001, ADR-0002]
capability: sdd-export
---
# SPEC-0002: Export a OpenSpec, Spec Kit y GSD

## Why
Los equipos que ya usan OpenSpec, Spec Kit o GSD no van a mantener dos juegos de documentos. Necesitan que la spec refinada con conclave llegue a su herramienta en el formato que esa herramienta lee, sin perder el bloqueo de zonas grises.

## Scope
- Comando `conclave export <SPEC-ID>` con `--to`, `--dry-run`, `--force` y `--phase`.
- Validación del resultado contra las reglas documentadas de OpenSpec 2.3.0, Spec Kit 1.5.0 y GSD Core 1.24.0.

### Non-goals
- Importar desde esos frameworks.
- Correr sus CLIs desde el binario.

## Business rules
1. BR-1: Solo se exporta una spec sin errores de lint ni zonas grises, y lo mismo para cada ADR que referencia.
2. BR-2: La fuente de verdad sigue siendo `docs/specs`; lo exportado se regenera.
3. BR-3: Nunca se pisa un archivo que conclave no generó.

## Requirements
### Requirement: Export to the detected framework
The system SHALL write the spec in the native layout of the repo's SDD framework, or of the one given with `--to`.

#### Scenario: OpenSpec repo
- **GIVEN** un repo con `openspec/` y una spec sin zonas grises
- **WHEN** se corre `conclave export SPEC-0001`
- **THEN** aparecen `proposal.md`, `tasks.md`, `.openspec.yaml` y `specs/<capability>/spec.md` en `openspec/changes/spec-0001-<slug>/`

### Requirement: Refuse grey zones
The system SHALL refuse to export a spec, or a spec whose ADRs, still have open questions or `[?]` markers.

#### Scenario: Spec with an open question
- **GIVEN** una spec con una pregunta sin tildar
- **WHEN** se corre `conclave export SPEC-0001`
- **THEN** el comando sale con código 1, lista la pregunta y no escribe archivos

### Requirement: Never overwrite foreign files
The system MUST NOT overwrite a file that lacks the conclave marker, and SHALL require `--force` to overwrite a previous export.

#### Scenario: Second export without force
- **GIVEN** una spec ya exportada
- **WHEN** se vuelve a correr `conclave export SPEC-0001`
- **THEN** el comando sale con código 1 y sugiere `--force`

## Tasks
1. Módulo `src/export.rs` con traducción y validación por framework → verify: `cargo test export`
2. Subcomando `export` con `--json` → verify: `bash scripts/e2e.sh`
3. Validar la salida de OpenSpec con su CLI real → verify: `npx -y @fission-ai/openspec@2.3.0 validate --all --strict`

## Open questions
- [x] ¿Qué hacer con los ADRs, si ningún framework los tiene? Van a `design.md`, `research.md` o `## Constraints` (ADR-0002).
