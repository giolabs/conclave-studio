# Conclave SDD

**ADRs y specs sin zonas grises, para Claude Code.** Un plugin con un binario en Rust que:

- arma una **memoria local** de todos los markdown del repo (más `CLAUDE.md` y `.claude/rules`) en un árbol binario en `.conclave/memory.idx`, que nunca sale de tu máquina;
- crea **ADRs, specs (feature o bug) y sprints** desde templates cortos y versionables, con encabezados compatibles con OpenSpec y Spec Kit;
- marca cada supuesto con `[?]` y cada duda en `## Open questions`, y **no deja aceptar** un documento mientras quede alguno;
- corre los comandos `## Verify` de cada ADR aceptado para comprobar que el código respeta sus reglas.

El agente propone y redacta en rondas cortas; vos decidís. Solo una persona, en su terminal, puede aceptar un ADR.

## Instalación

```bash
# 1. El binario (baja el release o compila con cargo si no hay release)
bash scripts/install.sh

# 2. El plugin, desde este repo
claude plugin marketplace add giolabs/conclave-sdd
claude plugin install conclave-sdd@conclave-sdd
```

Para desarrollo local: `cargo build --release` y `claude --plugin-dir .`.

## Uso en Claude Code

| Comando | Qué hace |
|---|---|
| `/conclave-sdd:init` | Configura el repo: stack, framework SDD, harness, memoria |
| `/conclave-sdd:adr` | Investiga y redacta un ADR con vos, hasta cero zonas grises |
| `/conclave-sdd:spec` | Spec de feature o bug con reglas de negocio y escenarios |
| `/conclave-sdd:sprint` | Sprint con specs `ready`, capacidad y riesgos |
| `/conclave-sdd:check` | Revisa el diff contra las reglas de los ADRs que aplican |

## Uso en la terminal

```bash
conclave init                       # wizard interactivo
conclave learn                      # tutorial: cómo escribir un buen ADR y una buena spec
conclave new adr "Paginación por cursor"
conclave lint --strict              # estructura + zonas grises, con número de línea
conclave context src/api/orders.ts  # qué ADRs gobiernan este archivo
conclave accept ADR-0001            # solo en terminal interactiva
conclave check                      # corre los Verify de los ADRs aceptados
conclave status                     # resumen en texto
conclave tui                        # tablero en vivo (ver abajo)
conclave search "autenticación"
conclave export SPEC-0003           # a OpenSpec, Spec Kit o GSD (el framework del repo)
```

Todos los comandos aceptan `--json` (es lo que usa el agente).

## Tablero en vivo: `conclave tui`

Claude Code no puede mostrar una TUI, así que el tablero corre en otra terminal al costado: un panel de tmux, la terminal del IDE o un ADE. Se actualiza solo cada vez que cambia un markdown, lo cambie Claude, vos o git.

- **Tablero** (`1`): ADRs, specs y sprints con estado, zonas grises, detalle y cuánto le falta para aceptarse. `a` acepta (con confirmación), `e` abre el doc en `$EDITOR`.
- **Zonas grises** (`2`): cada pregunta abierta y cada `[?]` con su contexto. Si Claude dejó opciones, `enter` o la letra de la opción la elige y la escribe en el documento. Un `[?]` se confirma tal cual con `enter` o se corrige con `e`.
- **Init**: si el repo no tiene config, arranca con el wizard.

Formato de las opciones (lo escriben los skills):

```markdown
## Open questions
- [ ] ¿FIFO o estándar?
  - a) FIFO, el orden por pedido importa ★
  - b) Estándar, más throughput
```

Al elegir `a` queda `- [x] ¿FIFO o estándar? → a) FIFO, el orden por pedido importa`. Los markdown siguen siendo la fuente de verdad: la TUI solo los edita.

## Ciclo de vida

| Tipo | Estados | Pasa a final con |
|---|---|---|
| ADR | `proposed` → `accepted` (→ `superseded` / `rejected`) | `conclave accept`: versión 1.0.0, inmutable |
| Spec | `draft` → `ready` → `done` | `conclave accept` |
| Sprint | `planned` → `active` → `closed` | `conclave accept` |

Un ADR aceptado no se edita: si la decisión cambia, se escribe uno nuevo con `supersedes`.

## Export a OpenSpec, Spec Kit y GSD

`conclave export SPEC-NNNN` traduce una spec sin zonas grises, junto con los ADRs de su `adrs:`, al formato del framework del repo (o al de `--to`). Valida el resultado contra las reglas de ese framework y escribe todo o nada. `--dry-run` valida sin escribir.

| Framework (versión verificada) | Dónde escribe | Los ADRs van a |
|---|---|---|
| OpenSpec 2.3.0 | `openspec/changes/spec-nnnn-<slug>/`: `proposal.md`, `tasks.md`, `.openspec.yaml`, `specs/<capability>/spec.md` | `design.md` |
| Spec Kit 1.5.0 | `specs/NNN-<slug>/`: `spec.md`, `tasks.md` | `research.md` |
| GSD Core 1.24.0 | `.planning/phases/NN-<slug>/NN-SPEC.md` (`--phase N` para una fase existente) | `## Constraints` |

Para OpenSpec, poné `capability: <nombre-kebab>` en el frontmatter de la spec; si no, usa el slug del título. Cada archivo generado lleva la marca `conclave: SPEC-NNNN`: conclave nunca pisa un archivo sin esa marca, y para regenerar uno suyo pide `--force`. Las decisiones están en [ADR-0002](docs/adr/ADR-0002-export-a-frameworks-sdd.md).

## Configuración

`.conclave/config.toml` (se commitea): idioma, modo solo/team, framework SDD, carpetas y prefijos, fuentes de investigación. `.conclave/memory.idx` es caché: está en `.gitignore` y se regenera con `conclave scan`.

## Decisiones de este proyecto

Ver [docs/adr](docs/adr) y [docs/specs](docs/specs).
