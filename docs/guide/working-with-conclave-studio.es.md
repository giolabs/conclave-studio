# Manual de instrucciones de Conclave Studio

<!-- chapter: prologue -->
## Prólogo

### ¿Qué es Conclave Studio?

Conclave Studio es un espacio de trabajo local para construir software con un equipo asistido por IA. Conecta la intención de producto, las decisiones técnicas y la implementación alrededor de un repositorio Git. Vos ocupás el rol de Product Owner. El PM y el Tech Lead preparan ideas, ADR y specs. Los bots implementadores toman las tareas, QA revisa el resultado y vos decidís qué avanza.

Los archivos Markdown del repositorio conservan el historial de lo que el equipo acordó y por qué. Studio hace visible ese trabajo en el tablero, la bandeja de decisiones y los traspasos. Claude Code y Codex son los entornos que ejecutan los agentes.

### ¿Qué queremos lograr?

- **Que las decisiones se puedan revisar.** Registrar alternativas, compromisos y criterios de aceptación antes de implementar.
- **Que el trabajo sea trazable.** Seguir una idea a través de su ADR, SPEC, tareas y revisión, y saber quién tiene el próximo paso.
- **Que el equipo mantenga el control.** Pedir cambios, confirmar decisiones y revisar la evidencia en los momentos importantes.
- **Que el flujo sea portable.** Usar los mismos archivos de proyecto en Studio, Git, la terminal y las revisiones del equipo.

### ¿Hacia dónde queremos llegar?

El próximo paso es hacer visible el impacto de una funcionalidad más temprano. Architecture Preview conecta una SPEC y sus criterios de aceptación con las capas, los archivos y las reglas de los ADR que podría afectar. El objetivo es revisar cómo quedaría el cambio mientras todavía se puede ajustar el plan.

A más largo plazo, el roadmap explora conectar decisiones y tareas con pull requests, CI y gestores de issues, trabajar con varios repositorios en un mismo espacio y llevar Studio a más plataformas. Son líneas de trabajo planificadas. Los capítulos siguientes explican los flujos disponibles en la app.

<!-- chapter: 1-set-up -->
## Configurá Studio y abrí un repositorio

1. Desde la bienvenida elegí **English** o **Español**. Podés cambiarlo después en **Ajustes → Apariencia e idioma**.
2. Continuá en modo local y conectá Claude Code o Codex. Studio comprueba que la CLI esté instalada y que ya hayas iniciado sesión en ella. Con un runtime listo podés continuar.
3. Elegí una carpeta Git. Si el proyecto ya usa Conclave, Studio muestra el mapa de documentos. Si falta configurarlo, el asistente te guía por el framework, el idioma de los documentos, las carpetas y el equipo.
4. Revisá la configuración antes de aplicarla. Abrí **Requisitos** para comprobar qué herramientas y archivos faltan.

<!-- chapter: 2-find-your-way-around -->
## Ubicate en el workspace

- **Trabajo** reúne el **Tablero del equipo**, **Roadmap** y **Sprints**. Usá el tablero para ver quién tiene cada tarjeta y el plan para seguir las entregas.
- **Ejecuciones** contiene la **Sala de operaciones** y el **Flujo de traspasos**. Ahí podés ver la actividad de los agentes y cómo pasan los artefactos de un rol a otro.
- **Decisiones** abre la **Bandeja de decisiones**, con aprobaciones, preguntas y tareas para asignar.
- **Proyecto** reúne **Documentos**, **Requisitos** y **Calidad y seguridad**, que agrupa **AI Slop** y **AI Security** en la app de escritorio.
- **Ajustes del equipo** queda debajo de esos grupos. Los bots y sus estados quedan fijos al pie de la barra lateral, junto a **Ayuda** y a los accesos de tema e idioma.

<!-- chapter: 3-the-loop-idea--adr--spec--tasks--code--review -->
## Llevá una idea hasta revisión

1. En el tablero, elegí **Nueva idea** y describí el problema, para quién es y qué resultado esperás.
2. El PM redacta la idea. El Tech Lead prepara el ADR y, después de tu aprobación, la SPEC.
3. Revisá los criterios de aceptación y resolvé los puntos abiertos antes de marcar la SPEC como lista.
4. Asigná las tareas. El bot implementador trabaja en su propia rama y QA revisa el resultado contra la SPEC. Vos decidís si se aprueba o se piden cambios.

### Antes de aceptar una decisión

Leé la propuesta, revisá las alternativas y respondé las preguntas pendientes. Un cambio a un ADR ya aceptado se documenta en un ADR nuevo que reemplaza al anterior.

![Tablero del equipo con tarjetas en distintas etapas](./images/manual/es/team-board.webp "Leé las columnas desde Idea hasta Hecho. Abrí la tarjeta del próximo paso cuando Studio necesita tu decisión.")

<!-- chapter: 4-the-decision-inbox -->
## Revisá y tomá decisiones

Abrí **Bandeja de decisiones**. En **Pendientes** podés desplegar **Agentes esperando**, **Documentos para revisar** o **Tareas para asignar**. La búsqueda también encuentra tareas dentro de los grupos plegados.

- **Aceptar** aplica el cambio de estado después de tu confirmación.
- **Solicitar cambios** devuelve el documento con tu comentario.
- Si un bot pide permiso, **Revisar permiso** desde el Tablero, la Sala o la notificación abre la misma solicitud en la Bandeja. Revisá el comando completo antes de responder. Cuando aprobás, Studio vuelve al registro de esa ejecución. Las preguntas de Discovery se responden en el wizard.
- En **Tareas para asignar**, desplegá la SPEC y abrí el ticket. Revisá su alcance y el comando de verificación, si está definido. Revisá la recomendación del PM y su motivo, o usá **Pedir recomendación al PM** si la SPEC ya estaba lista. Podés cambiar el bot antes de usar **Confirmar asignación**.
- En **Tablero del equipo**, elegí **Iniciar implementación** en la tarea asignada. Studio crea el worktree y abre la ejecución. Si falta el primer commit de Git al confirmar una asignación, el Tech Lead prepara una base local con la SPEC y los ADR vinculados. Studio guarda el commit y habilita **Iniciar implementación**. Si la preparación requiere intervención, el Tablero conserva la asignación y permite reintentar o revisar los archivos.

Elegí **Preguntar a Bot Tech Lead** para pedirle que explique una propuesta desde la misma decisión. Su respuesta aparece en el panel de conversación. Los campos sin completar muestran la sección y qué información falta. Si le pedís al bot que los complete, la Bandeja actualiza las preguntas en vivo y, cuando termina, muestra qué líneas se agregaron o cambiaron en el Markdown para que puedas revisarlas antes de aceptar. **Pedir cambios** registra tu nota y devuelve el borrador al autor para revisión.

![Bandeja de decisiones con elementos pendientes de revisión](./images/manual/es/decision-inbox.webp "Abrí un elemento para revisar la propuesta y las acciones disponibles.")

<!-- chapter: 5-reading-a-document -->
## Leé una SPEC, un ADR o una nota

Abrí el documento desde el tablero, la bandeja o la biblioteca. Podés leer el resultado renderizado, ver el Markdown y comparar el diff con otra versión. **Preguntarle al autor** abre una conversación sobre el documento.

Cuando la SPEC tiene una declaración de arquitectura válida, **Ver arquitectura** enlaza los criterios de aceptación con el diagrama, los archivos involucrados y las reglas de los ADR. Desde allí podés pedir cambios en la SPEC o proponer una revisión del ADR.

<!-- chapter: operations-room -->
## Sala de operaciones

Abrí **Sala de operaciones** desde la barra lateral del workspace. Arriba podés ver qué agentes están trabajando, cuántos elementos esperan tu decisión y cuál fue el último resultado. **Necesita tu decisión** reúne las preguntas, los permisos y las tareas agrupadas por SPEC. El historial conserva los mensajes, los cambios de documentos y los traspasos, con filtros por agente o evento. **Marcar todo como leído** limpia el contador de notificaciones. Las decisiones y permisos siguen pendientes hasta que los respondas. Desactivá **Seguir al final** para leer eventos anteriores y usá **Volver a lo último** para ponerte al día.

![Línea de tiempo y panel de decisión de la Sala de operaciones](./images/manual/es/operations-room.webp "Abrí una decisión junto a la actividad registrada del equipo.")

- Elegí **Vista previa** para leer el Markdown junto a la línea de tiempo. **Abrir en Documentos** abre la vista del workspace. Los borradores sin identificador se abren en solo lectura.
- Elegí **Ver decisión** para revisar la propuesta, el documento relacionado y el impacto registrado. Cuando Studio lo permite, podés aceptar con la confirmación nativa o pedir cambios con una nota. Usá **Abrir en la Bandeja de decisiones** para resolver zonas grises o asignar tareas. Los cuestionarios de Discovery se abren en el wizard para que el PM espere tu respuesta completa.
- Cuando un agente se detiene, Studio muestra el motivo informado y la hora de renovación si está disponible. Abrí el uso de agentes para consultar los límites o volvé a Discovery para retomar o cambiar de agente.

<!-- chapter: 6-watching-the-team-handoff-flow-activity-and-bot-detail -->
## Seguí el trabajo del equipo

En **Flujo de traspasos**, el mapa muestra quién trabaja, la línea de tiempo muestra cuándo y la actividad en vivo muestra qué pasó. Abrí la ficha de un bot para revisar su tarea, conversación, estado y traspasos.

Podés pausar el equipo desde el flujo o gestionar una ejecución puntual desde la ficha del bot. Si Studio indica que necesita una decisión tuya, abrí el siguiente paso desde el tablero o la bandeja.

![Mapa de traspasos con actividad y línea de tiempo](./images/manual/es/handoff-flow.webp "El mapa muestra los bots y sus rutas. La línea de tiempo y la actividad en vivo dan contexto a cada traspaso.")

<!-- chapter: 7-documents-sprints-and-search -->
## Encontrá documentos y seguí el plan

Usá **Documentos** para navegar por tipo y estado. Desde el workspace, **⌘K** abre la búsqueda por ID, título o texto. Usá las flechas para recorrer los resultados y **Enter** para abrir uno.

**Roadmap** reúne el plan de entrega después de Discovery. **Sprints** muestra las tareas del sprint y su avance. El tablero sigue mostrando a qué etapa llegó cada tarea.

![Biblioteca de documentos con archivos del repositorio](./images/manual/es/documents.webp "Usá la lista para encontrar documentos por tipo y estado. Abrí una fila para leerla.")

<!-- chapter: discovery-roadmap-and-delivery -->
## Discovery, Roadmap y entrega

### Pasá de una idea a un plan

Elegí **Nuevo proyecto** y describí el problema, a quién afecta y cómo sabrías que se resolvió. En Discovery, el PM reúne contexto, plantea preguntas y prepara el manifiesto del MVP, el stack técnico, el modelo de datos, las reglas de negocio y el plan de entrega. Revisá las propuestas y pedí cambios si una hipótesis necesita más trabajo. **Listo para planificar** indica que los documentos de producto ya pueden alimentar el Roadmap.

### Leé el Roadmap

Abrí **Roadmap** desde Discovery o el espacio de trabajo. Revisá el alcance de lanzamiento y las épicas. Seleccioná una épica para ver su objetivo y cómo encaja en el plan. El roadmap lee los documentos de producto en Markdown, entre ellos `docs/product/scrum.md`.

![Roadmap con el objetivo de producto y las épicas](./images/manual/es/roadmap.webp "Seleccioná una épica para inspeccionar su objetivo y el trabajo que le asigna el plan.")

### Seguí la entrega en Sprints

Abrí **Sprints** para ver el objetivo del sprint, las specs vinculadas y sus tareas. Entrá en el documento del sprint si necesitás leer el plan en Markdown. El avance refleja las specs y las tareas que existen en el repositorio.

![Vista de entrega con el objetivo del sprint y sus tareas](./images/manual/es/sprints.webp "Seguí el objetivo y comprobá cuántas tareas vinculadas avanzaron en el tablero.")

<!-- chapter: architecture-preview -->
## Architecture Preview

1. Abrí una SPEC que tenga una declaración de arquitectura válida y elegí **Ver arquitectura**.
2. Usá **Actual** para ver las capas y dependencias observadas. Usá **Propuesto** para ver los archivos y relaciones declarados para la funcionalidad.
3. Seleccioná un criterio de aceptación para inspeccionar sus tareas y los archivos que se crearían o modificarían.
4. Si una dependencia propuesta entra en conflicto con un ADR aceptado, abrí la regla desde el inspector. Podés pedir cambios en la SPEC o redactar una revisión del ADR para aprobar por separado.

El diagrama propuesto anticipa lo que dice la declaración. El diagrama actual y el análisis del repositorio muestran la evidencia estática que Studio pudo leer.

![Capas de la arquitectura propuesta junto a un criterio y una regla de ADR](./images/manual/es/architecture-preview.webp "Elegí un escenario, compará las dependencias actuales y propuestas y abrí el ADR relacionado desde el inspector.")

<!-- chapter: 8-your-team-runtimes-models-and-effort -->
## Configurá el equipo y los modelos

Desde **Ajustes del equipo**, revisá el runtime y las instrucciones de cada bot. Las definiciones del equipo están versionadas en `.conclave/team/`.

En **Modelos**, elegí una plantilla o ajustá el modelo y el esfuerzo por rol. En **Ajustes** del menú lateral podés consultar el uso informado por cada runtime.

![Ajustes de los roles del equipo y sus runtimes](./images/manual/es/team-settings.webp "Abrí un rol para ver su modelo, runtime e instrucciones.")

<!-- chapter: 9-requirements-logs-and-troubleshooting -->
## Resolvé problemas de configuración

1. Abrí **Requisitos**. Revisá por separado las herramientas de la Mac y los archivos del proyecto.
2. Si falta una CLI o su sesión, abrí la acción correspondiente y revisá el comando antes de ejecutarlo.
3. Volvé a comprobar los requisitos. Si el problema sigue, abrí **Ayuda → Abrir registros** para localizar el log de Studio.

![Requisitos agrupados por máquina y repositorio](./images/manual/es/requirements.webp "Usá el estado de cada comprobación para encontrar el requisito que falta antes de empezar.")

<!-- chapter: ai-slop-and-ai-security -->
## AI Slop y AI Security

### Revisá la calidad del código con AI Slop

Abrí **AI Slop**, elegí una comparación disponible para el checkout y ejecutá SlopLens. Revisá el puntaje y abrí un hallazgo para ver la regla, el fragmento de código y la ubicación. Con **Corregir con un bot** podés preparar un borrador y revisarlo antes de enviarlo.

![Resultados de SlopLens y detalle de un hallazgo](./images/manual/es/ai-slop.webp "Seleccioná un hallazgo para inspeccionar la regla, la ubicación y el fragmento de código.")

### Revisá una auditoría con AI Security

Ejecutá la auditoría de seguridad de Cloudflare en un runtime compatible e importá su reporte JSON en **AI Security**. Elegí el alcance de repositorio o rama que corresponda al reporte. Abrí un hallazgo para leer la severidad, el veredicto de verificación y la sugerencia de corrección. Revisá los huecos de cobertura además de los hallazgos confirmados. **Preparar corrección** deja un borrador para revisar.

![Reporte de Cloudflare importado con un hallazgo seleccionado](./images/manual/es/ai-security.webp "Usá el alcance, la severidad y el veredicto para decidir qué revisar primero.")

<!-- chapter: 10-the-same-work-from-the-terminal-and-claude-code -->
## Trabajá también desde la terminal

Studio y el comando `conclave` usan los mismos archivos del repositorio. Podés editar Markdown con tu editor y ver los cambios en la app. Usá `conclave check <ID>` para verificar un documento.

La referencia completa de este capítulo incluye la tabla de comandos, las acciones equivalentes de Studio y las skills de Claude Code.

<!-- chapter: where-things-live-in-your-repo -->
## Ubicá los archivos del proyecto

| Archivo o carpeta | Qué contiene |
| --- | --- |
| `.conclave/config.toml` | Idioma de los documentos, carpetas, framework y configuración del repositorio. |
| `.conclave/team/` | Definiciones de los bots del proyecto. |
| `docs/ideas/`, `docs/adr/`, `docs/specs/`, `docs/sprints/` | Carpetas predeterminadas para los documentos de trabajo. |
| `.conclave/studio/` | Estado local de Studio, historial y worktrees de los bots. |

El idioma de la interfaz se elige en **Apariencia e idioma**. El de los documentos se lee del valor `lang` en el repositorio.

<!-- chapter: keyboard-shortcuts -->
## Atajos de teclado

| Teclas | Acción |
| --- | --- |
| ⌘K / Ctrl+K | Buscar en el workspace. |
| ⌘O / Ctrl+O | Abrir un repositorio desde Inicio. |
| ⌘? | Abrir Ayuda en macOS. |
| ↑ / ↓ y Enter | Recorrer y abrir resultados. |
| ← / → y Esc | Navegar el recorrido o salir. |
| Esc | Cerrar la búsqueda o el selector de modelos. |

Desde **Ayuda → Atajos de teclado** podés buscar por acción o tecla.
