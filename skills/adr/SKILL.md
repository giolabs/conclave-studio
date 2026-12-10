---
name: adr
description: Redacta un ADR (decisión de arquitectura) junto con el usuario, en rondas cortas y sin zonas grises. Usar con "/conclave-sdd:adr", "generá un ADR", "decidí entre X e Y", "¿qué usamos para X y por qué?".
argument-hint: "[pregunta o decisión]"
---

# ADR en rondas cortas

Un ADR registra UNA decisión. Corto (menos de 80 líneas), reglas verificables, nada inventado.
Vos proponés; el usuario decide. Nunca cambies `status` a `accepted`: eso lo hace una persona con `conclave accept` en su terminal.

## 0. Contexto (sin preguntar todavía)
- Si no existe `.conclave/config.toml`, seguí el skill `init` primero.
- `conclave --json search "<términos de la decisión>"` para ver ADRs, specs y docs relacionados. Leé los que aparezcan arriba.
- Si la decisión toca archivos concretos: `conclave --json context <archivos>` para ver qué ADRs ya aplican y sus reglas.
- Leé `CLAUDE.md` y `.claude/rules` si existen. Una regla ahí que contradiga la propuesta es un hallazgo, no un detalle.

## 1. Investigar (fuentes de `sources` en el config)
- `docs`: documentación oficial de la versión que está en el lockfile (Context7 o la web oficial). Anotá URL y versión.
- `repo`: contá usos reales (`grep -rn`), leé el lockfile, mirá `git log -S "<término>"` por intentos revertidos.
- `github` / `tracker`: issues o tickets relacionados, si hay conector.
- Al menos dos opciones reales más "no hacer nada". Descartá por evidencia, no por gusto.

## 2. Borrador
- `conclave --json new adr "<título que nombra problema y solución>"` y completá el archivo que devuelve.
- Cada hecho del Context lleva su fuente. Lo que no pudiste verificar queda marcado con `[?]`.
- Rules: una por línea, `R-NNNN-k MUST / MUST NOT / SHOULD`, cada una comprobable.
- Verify: comandos que salen con 0 cuando se cumplen las reglas (ej. `! grep -rn "offset" src/api`). Probalos antes de escribirlos.
- `applies_to`: los globs más chicos que cubren la decisión.
- Out of scope: lo que alguien podría suponer y este ADR no decide.
- Cada pregunta abierta lleva sus opciones debajo, con este formato exacto (la TUI las lee y el usuario elige con una tecla):
  ```
  - [ ] ¿Pregunta?
    - a) Opción ★
    - b) Otra opción
  ```
  `★` marca tu recomendación (una sola). Al elegir, la pregunta queda `- [x] ¿Pregunta? → a) Opción`: leela así en la ronda siguiente.

## 3. Rondas
1. `conclave --json lint <archivo>` → lista de zonas grises con número de línea.
2. Mostrale al usuario el resumen (Decision + Rules) y hacé como máximo 3 preguntas de opción múltiple sobre los `[?]` que más pesan. Recomendá una opción en cada una y decí por qué.
3. Aplicá las respuestas, borrá los `[?]` resueltos, subí `version` (0.x.y) si cambió algo sustancial.
4. Repetí hasta que `conclave lint --strict <archivo>` pase.

## 4. Cierre
Decile: "Está listo para aceptar. En tu terminal: `conclave accept ADR-NNNN` (o la tecla `a` en `conclave tui`)". Si quedó algo sin resolver, listalo; no lo escondas.
