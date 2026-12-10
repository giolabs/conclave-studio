---
name: spec
description: Redacta una spec de feature o de bug con reglas de negocio, requisitos y escenarios, refinada con el usuario hasta que no queden zonas grises. Usar con "/conclave-sdd:spec", "armá la spec", "especificá esta feature", "documentá este bug".
argument-hint: "[feature o bug]"
---

# Spec en rondas cortas

Una spec describe UN cambio (feature o bug). La decisión de arquitectura va en un ADR, no acá.
Si en el camino aparece una decisión sin tomar, frená y proponé `/conclave-sdd:adr` para esa decisión.

## 0. Contexto
- `conclave --json search "<términos>"` y `conclave --json status`: ADRs aceptados que aplican, specs parecidas.
- Para un bug: reproducilo o encontrá dónde vive (archivo, función, commit que lo introdujo con `git log -S`). Sin reproducción, eso es la primera pregunta abierta.

## 1. Borrador
- `conclave --json new spec "<título>" --type feature|bug` y completá el archivo.
- Why: el problema de negocio en 2 o 3 líneas (bug: qué ve el usuario).
- Scope y Non-goals explícitos.
- Business rules numeradas (BR-1, BR-2) en lenguaje del dominio. Acá vale preguntar mucho: es lo que el agente menos sabe.
- Requirements: encabezados en inglés tal cual (`### Requirement:`, `#### Scenario:`, GIVEN/WHEN/THEN), porque OpenSpec y Spec Kit los parsean. La prosa en el idioma del config.
- Tasks: chicas, ordenadas, cada una con `→ verify: <comando>`.
- `adrs:` en el frontmatter con los ADRs que respeta. Si una tarea viola una regla de un ADR (`conclave context`), es un error, no un detalle.
- Lo que supongas va con `[?]`.
- Cada pregunta abierta lleva sus opciones debajo, con este formato exacto (la TUI las lee y el usuario elige con una tecla):
  ```
  - [ ] ¿Pregunta?
    - a) Opción ★
    - b) Otra opción
  ```
  `★` marca tu recomendación (una sola). Al elegir, la pregunta queda `- [x] ¿Pregunta? → a) Opción`: leela así en la ronda siguiente.

## 2. Rondas
1. `conclave --json lint <archivo>`.
2. Máximo 3 preguntas de opción múltiple por ronda, priorizando reglas de negocio y alcance. Recomendá una opción.
3. Aplicá, repetí hasta que `conclave lint --strict <archivo>` pase.

## 3. Cierre
"Lista para pasar a ready. En tu terminal: `conclave accept SPEC-NNNN`." No implementes en este paso salvo que te lo pidan.
Si el repo usa OpenSpec, Spec Kit o GSD (`framework` en `.conclave/config.toml`), ofrecé `conclave --json export SPEC-NNNN --dry-run` y, si da ok, el export real.
