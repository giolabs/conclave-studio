---
kind: adr
id: ADR-0002
status: proposed        # proposed | accepted | superseded | rejected — solo una persona acepta (`conclave accept`)
version: 0.1.0          # semver mientras está en proposed; al aceptar pasa a 1.0.0 y queda inmutable
date: 2026-12-10
deciders: [lucasgio]
applies_to: ["src/export.rs"]
supersedes: []
specs: [SPEC-0002]
---
# ADR-0002: El formato de conclave es la fuente; los archivos de OpenSpec, Spec Kit y GSD se generan

## Context
- El usuario eligió formato propio con encabezados de OpenSpec más export/validate por framework detectado (cuestionario, 2026-12-09).
- OpenSpec 2.3.0 guarda cada cambio en `openspec/changes/<id>/` (proposal, tasks, design, `specs/<capability>/spec.md` con `## ADDED Requirements`) y su validador exige SHALL/MUST, un escenario por requisito y `## Why` de 50 a 1000 caracteres (`@fission-ai/openspec@2.3.0`, `schemas/spec-driven/schema.yaml` y `dist/core/validation/constants.js`).
- Spec Kit 1.5.0 usa `specs/NNN-slug/spec.md` con secciones obligatorias User Scenarios & Testing, Requirements y Success Criteria, y no trae validador de specs (`specify-cli==1.5.0`, `templates/spec-template.md`).
- GSD Core 1.24.0 lee `.planning/phases/NN-slug/NN-SPEC.md` y toma Goal, Boundaries, Constraints y Acceptance Criteria como requisitos cerrados (`@opengsd/gsd-core@1.24.0`, `gsd-core/templates/spec.md`, `workflows/discuss-phase.md`).
- Ninguno de los tres tiene ADRs: OpenSpec tiene `design.md`, Spec Kit `research.md` (Decision / Rationale / Alternatives considered) y GSD `Constraints` en la spec de fase.

## Decision
`conclave export SPEC-NNNN` traduce una spec sin zonas grises (y los ADRs de su `adrs:`) al formato del framework del repo, valida el resultado contra las reglas documentadas de ese framework y recién ahí escribe. Los ADRs viajan como `design.md` (OpenSpec), `research.md` (Spec Kit) o `## Constraints` (GSD).

## Rules
- R-0002-1 MUST NOT exportar una spec, ni un ADR que ella referencia, con errores de lint o zonas grises.
- R-0002-2 MUST NOT escribir ningún archivo si la validación del framework falla: se escribe todo o nada.
- R-0002-3 MUST marcar cada archivo generado con el comentario HTML `conclave: SPEC-NNNN` y MUST NOT sobrescribir un archivo que no tenga esa marca.
- R-0002-4 MUST pedir `--force` para sobrescribir un export anterior.
- R-0002-5 MUST NOT invocar las CLIs de los frameworks ni la red desde el binario.

## Verify
```bash
cargo test --quiet export
! grep -nE "Command::new|reqwest|ureq|TcpStream" src/export.rs
```

## Alternatives
- Escribir directo en el formato de cada framework: descartado; perdemos el bloqueo de zonas grises y los ADRs con reglas verificables.
- Llamar a `openspec validate` desde el binario: descartado por ahora; agrega una dependencia de Node en runtime. El usuario lo puede correr después.
- No hacer nada: descartado; el usuario pidió export/validate por framework.

## Consequences
- Bueno: un repo con OpenSpec, Spec Kit o GSD recibe archivos que su herramienta ya entiende, sin perder la fuente en `docs/specs`.
- Malo: la traducción tiene pérdidas (Spec Kit pide prioridades y criterios de éxito que la spec no tiene; se derivan del orden de los requisitos y de los THEN de los escenarios).
- Malo: si un framework cambia su formato hay que actualizar `src/export.rs`; las versiones verificadas están fijadas arriba.

## Out of scope
- Importar desde OpenSpec, Spec Kit o GSD hacia conclave.
- Exportar sprints, o ADRs sueltos sin una spec que los referencie.
- Editar `ROADMAP.md` de GSD o `config.yaml` de OpenSpec.

## Open questions
- [x] ¿Qué paquete es "GSD Core"? `@opengsd/gsd-core` (repo open-gsd/gsd-core).
