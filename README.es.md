# Conclave Studio

<img src="studio/electron/assets/conclave-graphite.svg" alt="Icono Graphite de Conclave Studio" width="80" height="80">

[English](README.md) · **Español**

Conclave Studio te ayuda a planificar y construir software con agentes de IA. Las decisiones, las especificaciones y el historial de trabajo viven en tu repositorio Git. La app de macOS usa Electron con un backend en Rust. La CLI `conclave` y el plugin de Claude Code trabajan con los mismos archivos Markdown en macOS y Linux.

## Empezá en macOS

1. Descargá el DMG universal desde [GitHub Releases](https://github.com/giolabs/conclave-studio/releases/latest) y arrastrá **Conclave Studio** a Aplicaciones. El mismo instalador sirve para Apple Silicon e Intel.
2. Abrí Studio, seguí en modo local y abrí un repositorio Git o empezá un proyecto a partir de una idea.
3. Para ejecutar agentes, instalá [Claude Code](https://code.claude.com/docs) o la [CLI de Codex](https://developers.openai.com/codex/cli) e iniciá sesión en tu terminal. Studio ejecuta las herramientas instaladas. La pantalla **Requisitos** te ayuda a verificar la configuración.

Si venís de la v0.1.x, cerrá la app anterior e instalá el DMG de Electron de forma manual. En el primer arranque, Studio importa los repositorios recientes y el estado de la configuración inicial al nuevo perfil. Si ya usás Electron, abrí **Ayuda → Buscar actualizaciones**.

## Qué podés hacer en Studio

| Pantalla | Qué podés hacer |
| --- | --- |
| **Sala de operaciones** | Seguí la actividad de los agentes en vivo, previsualizá Markdown y abrí una decisión pendiente directamente en la Bandeja de decisiones. |
| **Tablero del equipo, Decisiones y Flujo de traspasos** | Seguí el trabajo, revisá decisiones y consultá los traspasos entre agentes. Abrí **Archivos** en el tablero para filtrar el repositorio, ver estados de Git y previsualizar archivos en solo lectura. |
| **Nuevo proyecto, Discovery, Roadmap y Sprints** | Convertí una idea en un proyecto, revisá sus documentos y planificá la entrega. |
| **Architecture Preview** | Abrí una SPEC para revisar sus criterios de aceptación, las capas y archivos propuestos, y los ADR relacionados. Desde la vista previa podés solicitar un cambio a la SPEC o proponer una revisión de un ADR. |
| **AI Slop y AI Security** | Ejecutá la CLI de SlopLens instalada localmente y revisá los hallazgos. Importá informes de auditoría de Cloudflare y prepará tareas de seguimiento. |
| **Ayuda y Apariencia** | Abrí el manual ilustrado o los atajos de teclado y cambiá entre inglés y español. |

El instalador de la v0.2.1 usa el icono Graphite de Pencil en Finder y el Dock. Los agentes pueden redactar decisiones y traspasar trabajo. Vos aprobás los ADR y decidís cuándo una SPEC queda lista. Los documentos y las sesiones de los agentes se guardan localmente en el repositorio.

Para compilar, empaquetar y firmar releases, consultá [Desarrollo y publicación de Studio](studio/README.md).

## Instalá la CLI y el plugin

La CLI funciona en macOS con Apple Silicon e Intel, y en Linux con x86_64 y arm64.

### En Claude Code

```text
/plugin marketplace add giolabs/conclave-studio
/plugin install conclave@giolabs
```

En la primera sesión, el plugin descarga la versión correspondiente de `conclave` desde GitHub Releases, verifica su SHA-256 y la guarda en `~/.local/share/conclave/bin`. Si antes instalaste `conclave-sdd@giolabs`, ejecutá `claude plugin marketplace update giolabs`.

### En la terminal

```bash
curl -fsSL https://raw.githubusercontent.com/giolabs/conclave-studio/main/scripts/install.sh | bash
```

El instalador descarga la última release, guarda la CLI en `~/.local/share/conclave/bin` y crea un enlace en `~/.local/bin`. Definí `CONCLAVE_VERSION` para instalar una versión específica o `CONCLAVE_BIN_DIR` para elegir la carpeta del enlace. Si tenés Rust, también podés compilar desde el repositorio.

```bash
cargo install --locked --git https://github.com/giolabs/conclave-studio
```

## Trabajá con ideas, ADR y SPEC

La CLI indexa los Markdown del repositorio como memoria local. Crea ideas, ADR, especificaciones y sprints con plantillas versionables. Una SPEC o un ADR con dudas abiertas sigue en revisión. El comando `conclave check` ejecuta las verificaciones de los ADR aceptados.

```bash
conclave init                      # configurá el repositorio
conclave new idea "Modo sin conexión"
conclave new adr "Paginación por cursor"
conclave lint --strict              # revisá estructura y dudas abiertas
conclave context src/api/orders.ts  # consultá qué ADR aplican a un archivo
conclave accept ADR-0001            # aceptá una decisión desde la terminal
conclave check                      # ejecutá las verificaciones de los ADR
conclave tui                        # seguí el trabajo en el tablero en vivo
conclave export SPEC-0003           # exportá a OpenSpec, Spec Kit o GSD
```

En Claude Code podés usar `/conclave:init`, `/conclave:adr`, `/conclave:spec`, `/conclave:sprint`, `/conclave:check`, `/conclave:discovery` y `/conclave:design`. Consultá la [referencia de la CLI y el plugin](README.md#usage-in-claude-code) para más comandos.

Podés configurar el idioma de los documentos con `lang = "es"` en `.conclave/config.toml`. Los títulos de sección y campos de metadatos se mantienen en inglés para que las herramientas de exportación los reconozcan.

## Roadmap

La v0.1 introdujo la CLI, el plugin y el primer workspace de macOS. La v0.2 incorpora Electron, Architecture Preview, Discovery, la planificación de entregas, el explorador y las pantallas de revisión.

Estamos explorando un onboarding con un recorrido técnico y otro guiado. El recorrido guiado cubriría la idea, la vista previa, el repositorio, la publicación y una explicación simple de calidad y seguridad. Las SPEC y los ADR seguirían disponibles para los dos perfiles.

Podés seguir el trabajo en [GitHub Issues](https://github.com/giolabs/conclave-studio/issues) y consultar las [decisiones](docs/adr) y [especificaciones](docs/specs) del proyecto.

## Contribuciones y licencia

Revisá la [guía de contribución](CONTRIBUTING.md), el [Código de Conducta](CODE_OF_CONDUCT.md) y el [canal para reportar vulnerabilidades](SECURITY.md).

[MIT](LICENSE) © Giolabs

[Borrador de privacidad](PRIVACY.md#aviso-de-privacidad-de-conclave-studio) · [Borrador de términos](TERMS.md#términos-de-uso-de-conclave-studio)
