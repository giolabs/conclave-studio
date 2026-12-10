---
name: sprint
description: Arma un sprint a partir de specs en estado ready, con objetivo, capacidad, orden y riesgos. Usar con "/conclave-sdd:sprint", "armá el sprint", "planificá el sprint", "qué entra en el sprint".
argument-hint: "[nombre o fechas]"
---

# Sprint

Un sprint es una lista ordenada de specs `ready` que entra en la capacidad del equipo. No es un documento nuevo de requisitos.

1. `conclave --json status`: specs por estado. Solo entran specs `ready` y sin errores.
   - Si el usuario quiere meter una spec en `draft`, ofrecé refinarla primero con `/conclave-sdd:spec`.
2. Preguntá en UNA tanda (AskUserQuestion): fechas, capacidad (puntos o días-persona), objetivo del sprint en una frase, y quién toma qué si es modo team.
3. `conclave --json new sprint "<nombre>"` y completá: Goal, tabla de Specs en orden de prioridad con estimación y owner, Risks (dependencias entre specs, ADRs pendientes, preguntas sin cerrar).
4. Si la suma de estimaciones supera la capacidad, decilo y proponé qué sacar. No ajustes estimaciones para que entre.
5. `conclave --json lint --strict <archivo>` hasta que pase. Para activarlo: `conclave accept SPRINT-NNNN` en la terminal del usuario.
