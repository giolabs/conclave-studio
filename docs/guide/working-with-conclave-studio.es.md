# Manual de instrucciones de Conclave Studio

<!-- chapter: 1-set-up -->
## Configurá Studio y abrí un repositorio

1. Desde la bienvenida elegí **English** o **Español**. Podés cambiarlo después en **Ajustes → Apariencia e idioma**.
2. Continuá en modo local y conectá Claude Code o Codex. Studio comprueba que la CLI esté instalada y que ya hayas iniciado sesión en ella. Con un runtime listo podés continuar.
3. Elegí una carpeta Git. Si el proyecto ya usa Conclave, Studio muestra el mapa de documentos. Si falta configurarlo, el asistente te guía por el framework, el idioma de los documentos, las carpetas y el equipo.
4. Revisá la configuración antes de aplicarla. Abrí **Requisitos** para comprobar qué herramientas y archivos faltan.

<!-- chapter: 2-find-your-way-around -->
## Ubicate en el workspace

- **Tablero del equipo** muestra las etapas, quién tiene cada tarjeta y qué necesita tu decisión.
- **Bandeja de decisiones** reúne aprobaciones, preguntas y tareas para asignar.
- **Flujo de traspasos** muestra el trabajo de los bots y qué artefactos pasan de uno a otro.
- **Documentos**, **Roadmap** y **Sprints** te ayudan a pasar de los archivos al plan de entrega.
- El pie de la barra lateral contiene **Ayuda**, el tema y **Ajustes**. El selector de repositorio está arriba.

<!-- chapter: 3-the-loop-idea--adr--spec--tasks--code--review -->
## Llevá una idea hasta revisión

1. En el tablero, elegí **Nueva idea** y describí el problema, para quién es y qué resultado esperás.
2. El PM redacta la idea. El Tech Lead prepara el ADR y, después de tu aprobación, la SPEC.
3. Revisá los criterios de aceptación y resolvé los puntos abiertos antes de marcar la SPEC como lista.
4. Asigná las tareas. El bot implementador trabaja en su propia rama y QA revisa el resultado contra la SPEC. Vos decidís si se aprueba o se piden cambios.

### Antes de aceptar una decisión

Leé la propuesta, revisá las alternativas y respondé las preguntas pendientes. Un cambio a un ADR ya aceptado se documenta en un ADR nuevo que reemplaza al anterior.

<!-- chapter: 4-the-decision-inbox -->
## Revisá y tomá decisiones

Abrí **Bandeja de decisiones** y entrá en un elemento de **Necesita tu decisión**. Leé el contexto y respondé las preguntas sin resolver.

- **Aceptar** aplica el cambio de estado después de tu confirmación.
- **Solicitar cambios** devuelve el documento con tu comentario.
- Si un bot está esperando una respuesta o permiso para ejecutar una herramienta, respondé desde su tarjeta. La pausa se conserva al recargar Studio.
- En una tarea lista para asignar, elegí el rol que la implementará.

<!-- chapter: 5-reading-a-document -->
## Leé una SPEC, un ADR o una nota

Abrí el documento desde el tablero, la bandeja o la biblioteca. Podés leer el resultado renderizado, ver el Markdown y comparar el diff con otra versión. **Preguntarle al autor** abre una conversación sobre el documento.

Cuando la SPEC tiene una declaración de arquitectura válida, **Ver arquitectura** enlaza los criterios de aceptación con el diagrama, los archivos involucrados y las reglas de los ADR. Desde allí podés pedir cambios en la SPEC o proponer una revisión del ADR.

<!-- chapter: 6-watching-the-team-handoff-flow-activity-and-bot-detail -->
## Seguí el trabajo del equipo

En **Flujo de traspasos**, el mapa muestra quién trabaja, la línea de tiempo muestra cuándo y la actividad en vivo muestra qué pasó. Abrí la ficha de un bot para revisar su tarea, conversación, estado y traspasos.

Podés pausar el equipo desde el flujo o gestionar una ejecución puntual desde la ficha del bot. Si Studio indica que necesita una decisión tuya, abrí el siguiente paso desde el tablero o la bandeja.

<!-- chapter: 7-documents-sprints-and-search -->
## Encontrá documentos y seguí el plan

Usá **Documentos** para navegar por tipo y estado. Desde el workspace, **⌘K** abre la búsqueda por ID, título o texto. Usá las flechas para recorrer los resultados y **Enter** para abrir uno.

**Roadmap** reúne el plan de entrega después de Discovery. **Sprints** muestra las tareas del sprint y su avance. El tablero sigue mostrando a qué etapa llegó cada tarea.

<!-- chapter: 8-your-team-runtimes-models-and-effort -->
## Configurá el equipo y los modelos

Desde **Ajustes del equipo**, revisá el runtime y las instrucciones de cada bot. Las definiciones del equipo están versionadas en `.conclave/team/`.

En **Modelos**, elegí una plantilla o ajustá el modelo y el esfuerzo por rol. En **Ajustes** del menú lateral podés consultar el uso informado por cada runtime.

<!-- chapter: 9-requirements-logs-and-troubleshooting -->
## Resolvé problemas de configuración

1. Abrí **Requisitos**. Revisá por separado las herramientas de la Mac y los archivos del proyecto.
2. Si falta una CLI o su sesión, abrí la acción correspondiente y revisá el comando antes de ejecutarlo.
3. Volvé a comprobar los requisitos. Si el problema sigue, abrí **Ayuda → Abrir registros** para localizar el log de Studio.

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
