---
name: init
description: Configura conclave en el repo actual (detecta stack, framework SDD y CLAUDE.md, arma la memoria local). Usar cuando el usuario dice "/conclave-sdd:init", "configurá conclave", o cuando otro comando de conclave falla porque falta .conclave/config.toml.
---

# Configurar conclave

1. Corré `conclave --json init --yes` (sin terminal interactiva no hay wizard).
   - Si responde que ya existe config, mostrá `.conclave/config.toml` y preguntá si quiere rehacerlo (`--force`). No lo rehagas sin un sí.
2. Mostrale al usuario lo detectado en una tabla corta: framework, stack, harness (`CLAUDE.md`, `.claude/rules`), carpetas de ADR/spec/sprint, idioma, fuentes.
3. Preguntá con AskUserQuestion, en UNA tanda, solo lo que no se pudo detectar o que conviene confirmar:
   - idioma de la prosa (es / en), modo (solo / team), carpetas de docs (default o las del framework SDD), fuentes de investigación.
4. Si cambia algo, editá `.conclave/config.toml` a mano (es TOML simple) y corré `conclave scan`.
5. Cerrá diciéndole que en su terminal puede correr `conclave init` (wizard), `conclave learn` (tutorial) y `conclave tui` en un panel al costado (tablero en vivo donde resuelve las zonas grises).

No crees ADRs ni specs en este paso.
