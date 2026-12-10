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
conclave status                     # tablero
conclave search "autenticación"
```

Todos los comandos aceptan `--json` (es lo que usa el agente).

## Ciclo de vida

| Tipo | Estados | Pasa a final con |
|---|---|---|
| ADR | `proposed` → `accepted` (→ `superseded` / `rejected`) | `conclave accept`: versión 1.0.0, inmutable |
| Spec | `draft` → `ready` → `done` | `conclave accept` |
| Sprint | `planned` → `active` → `closed` | `conclave accept` |

Un ADR aceptado no se edita: si la decisión cambia, se escribe uno nuevo con `supersedes`.

## Configuración

`.conclave/config.toml` (se commitea): idioma, modo solo/team, framework SDD, carpetas y prefijos, fuentes de investigación. `.conclave/memory.idx` es caché: está en `.gitignore` y se regenera con `conclave scan`.

## Decisiones de este proyecto

Ver [docs/adr](docs/adr) y [docs/specs](docs/specs).
