---
kind: adr
id: ADR-0001
status: proposed        # proposed | accepted | superseded | rejected — solo una persona acepta (`conclave accept`)
version: 0.1.0          # semver mientras está en proposed; al aceptar pasa a 1.0.0 y queda inmutable
date: 2026-12-10
deciders: [lucasgio]
applies_to: ["src/**", "bin/**", "skills/**", "hooks/**"]
supersedes: []
specs: [SPEC-0001]
---
# ADR-0001: Un binario Rust con salida JSON, orquestado por skills; la TUI vive fuera de Claude

## Context
- Claude Code ejecuta comandos sin terminal interactiva, así que una TUI no puede correr dentro de una sesión (verificado: `conclave accept` sin TTY sale con error).
- Los plugins ponen en el PATH de la herramienta Bash lo que haya en `bin/` (https://code.claude.com/docs/en/plugins-reference, consultado 2026-12-10).
- El usuario eligió Claude Code como centro de la experiencia y la TUI para setup, tutoriales y tablero (cuestionario, 2026-12-09).

## Decision
Un solo binario `conclave` hace todo lo determinista (escaneo, memoria, templates, lint, verify) y responde JSON con `--json`; los skills del plugin le dicen a Claude cuándo llamarlo. Las pantallas interactivas solo corren cuando hay terminal.

## Rules
- R-0001-1 MUST soportar `--json` en todos los subcomandos.
- R-0001-2 MUST NOT pedir input interactivo cuando no hay TTY o se pasó `--json`.
- R-0001-3 MUST NOT cambiar un documento a estado final (`accepted`, `ready`, `active`) sin TTY: eso lo hace una persona.
- R-0001-4 MUST NOT hacer requests de red desde el binario; la investigación la hace Claude con sus herramientas.
- R-0001-5 SHOULD mantener cada `SKILL.md` en menos de 80 líneas.

## Verify
```bash
cargo test --quiet
! grep -rnE "reqwest|ureq|hyper|TcpStream" src
for f in skills/*/SKILL.md; do [ "$(wc -l < "$f")" -lt 80 ] || exit 1; done
```

## Alternatives
- Servidor MCP en Rust: descartado para el MVP; agrega superficie y la TUI igual va aparte. Se puede sumar como modo del mismo binario.
- Skills solo en markdown, sin binario: descartado; el lint, la memoria y el bloqueo de aceptación tienen que ser deterministas.
- TUI como centro: descartado por el usuario.

## Consequences
- Bueno: una sola pieza de Rust, testeable sin Claude, con dos interfaces (JSON y terminal).
- Bueno: el bloqueo de aceptación no depende de que el modelo obedezca.
- Malo: claude.ai y Cowork no instalan plugins con `bin/`; el plugin es solo para Claude Code CLI y desktop.
- Malo: hay que distribuir binarios por sistema operativo.

## Out of scope
- Cómo se distribuye el binario (releases, install script): lo cubre SPEC-0001.
- Exportar a los formatos nativos de OpenSpec / Spec Kit.

## Open questions
- [x] ¿Centro en Claude Code o en la TUI? Claude Code (cuestionario 1.1).
