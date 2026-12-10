---
kind: spec
id: SPEC-0003
type: feature           # feature | bug
status: draft           # draft | ready | done — no pasa a ready con preguntas abiertas o [?]
date: 2026-12-10
adrs: [ADR-0001]
---
# SPEC-0003: Tablero TUI en vivo (`conclave tui`)

## Why
Claude Code no puede alojar una TUI (ADR-0001), y `conclave status` es una foto fija. Quien trabaja con el agente quiere ver en un panel al costado cómo avanzan los ADRs y las specs, y resolver las zonas grises sin volver al chat.

## Scope
- Subcomando `conclave tui` con ratatui: tablero, vista de zonas grises y wizard de init.
- Recarga automática cuando cambia cualquier markdown o el config, sin importar quién lo cambió.
- Resolver preguntas abiertas eligiendo una opción, confirmar supuestos `[?]`, abrir el doc en `$EDITOR` y aceptar con confirmación.
- Formato fijo de opciones bajo `## Open questions`, escrito por los skills `adr` y `spec`.

### Non-goals
- Vistas de memoria y tutorial dentro de la TUI (siguen en `conclave search` y `conclave learn`).
- Crear documentos desde la TUI: eso lo hace Claude con los skills.
- Hora local en la barra de estado: se muestra en UTC para no sumar una base de zonas horarias.

## Business rules
1. BR-1: Los markdown son la fuente de verdad. La TUI no guarda estado propio: toda acción edita el archivo y recarga.
2. BR-2: Aceptar desde la TUI sigue las mismas reglas que `conclave accept`: terminal interactiva, sin zonas grises y con confirmación explícita.
3. BR-3: Elegir una opción tilda la pregunta y deja la respuesta en la misma línea (`→ a) ...`), para que el agente la lea en la ronda siguiente.

## Requirements
### Requirement: Live dashboard
The system SHALL reload documents within about one second after any markdown file or the config changes on disk.

#### Scenario: Claude edits a spec while the TUI is open
- **GIVEN** `conclave tui` abierto en otro panel
- **WHEN** Claude tilda una pregunta abierta de una spec
- **THEN** el contador de zonas grises baja sin tocar ninguna tecla

### Requirement: Resolve grey zones by choosing
The system SHALL let a person resolve an open question by picking one of the options listed under it.

#### Scenario: Pick the recommended option
- **GIVEN** una pregunta `- [ ] ¿FIFO o estándar?` con opciones `a)` y `b)` debajo
- **WHEN** la persona elige `b` en la vista de zonas grises
- **THEN** la línea queda `- [x] ¿FIFO o estándar? → b) ...` y las opciones desaparecen del archivo

### Requirement: No TTY, no TUI
The system SHALL exit with an error when `conclave tui` runs without an interactive terminal or with `--json`.

#### Scenario: The agent runs it
- **GIVEN** la herramienta Bash de Claude Code, sin TTY
- **WHEN** se corre `conclave tui`
- **THEN** sale con código 2 y un mensaje que dice que se abra en otro panel

## Tasks
1. Opciones de preguntas: parseo y edición → verify: `cargo test tui::grey`
2. App, vistas y wizard sobre ratatui con TestBackend → verify: `cargo test tui::tests`
3. Subcomando y guarda de TTY → verify: `bash scripts/e2e.sh`
4. Skills y README con el formato de opciones → verify: `for f in skills/*/SKILL.md; do [ "$(wc -l < "$f")" -lt 80 ] || exit 1; done`

## Open questions
