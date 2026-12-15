# Conclave Studio Privacy Notice

**Draft for review** · [Español](#aviso-de-privacidad-de-conclave-studio)

This notice describes the desktop app and its optional connections. Conclave Studio can be used in local mode without a Studio account.

## What Studio uses

| Data | Purpose and location |
| --- | --- |
| Git repositories, Markdown, source files, prompts and agent sessions | Studio opens the repositories you choose and reads or writes files as part of the work you request. Project history and agent session records are stored with the repository. Your Git settings and actions determine what you push to a remote. |
| Recent repositories, onboarding and app preferences | Studio remembers your projects and settings on this device. The desktop app keeps its own profile and copies relevant settings during the first launch when migrating from the prior macOS app. |
| Optional Studio identity | When a provider is configured and you link an account, Studio opens the sign-in page in your browser. It fetches the provider's profile and saves the provider, issuer, user identifier and display name in the local profile. It uses the access token to retrieve that profile. |
| Logs and backups | Studio keeps rotating diagnostic logs on the Mac. App updates or data migrations can create local backups. Studio retains the three most recent backups created by this mechanism. |
| Release and update requests | The signed Electron updater checks GitHub Releases for the manifest and downloads the archive when you install an update. GitHub handles those requests under its own terms and privacy notice. |

## Third-party connections

When you run Claude Code or Codex, the runtime may send prompts, selected files or other project context to its provider according to the runtime setup and account terms. Studio launches the installed tools under your existing login. It does not collect their passwords. Git remotes, provider sign-in and any tool you run likewise have their own data practices.

## Your choices and contact

You can stay in local mode, decide which repositories to open, and decide when to use an external provider. You can inspect your repository and local Studio profile. Removing local files or backups does not remove copies you have pushed to a remote or data already held by another provider.

The legal controller, mailing address, contact email and effective date are pending confirmation. Before adopting this notice, confirm the applicable jurisdiction, the channel for privacy requests, provider retention and international transfers, and how to exercise applicable access, correction and deletion rights.

## Aviso de privacidad de Conclave Studio

**Borrador para revisión**

Este aviso describe la app de escritorio y sus conexiones opcionales. Podés usar Conclave Studio en modo local sin una cuenta de Studio.

| Datos | Uso y ubicación |
| --- | --- |
| Repositorios Git, Markdown, código, instrucciones y sesiones de agentes | Studio abre los repositorios que elegís y lee o escribe archivos para realizar el trabajo que pedís. El historial del proyecto y los registros de sesión se guardan en el repositorio. Tus acciones y ajustes de Git determinan qué subís a un remoto. |
| Repositorios recientes, configuración inicial y preferencias | Studio guarda los proyectos y ajustes en este dispositivo. Al migrar desde la app anterior de macOS, copia los datos de inicio relevantes al perfil nuevo. |
| Identidad opcional de Studio | Si hay un proveedor configurado y vinculás una cuenta, Studio abre la página de acceso en tu navegador. Consulta el perfil y guarda localmente el proveedor, el emisor, el identificador de usuario y el nombre visible. Usa el token de acceso para consultar ese perfil. |
| Registros y copias de respaldo | Studio conserva registros de diagnóstico rotativos en el Mac. Al actualizar o migrar datos puede generar copias locales y conserva las tres más recientes de ese mecanismo. |
| Consultas y descargas de actualizaciones | El actualizador firmado de Electron consulta GitHub Releases y descarga el paquete al instalar una actualización. GitHub aplica su propia política de privacidad. |

Cuando ejecutás Claude Code o Codex, la herramienta puede enviar instrucciones, archivos seleccionados u otro contexto al proveedor según la configuración y las condiciones de tu cuenta. Studio ejecuta las herramientas instaladas con tu sesión existente y no recopila sus contraseñas. Los remotos Git y los proveedores de identidad aplican sus propias condiciones.

Podés usar el modo local, elegir qué repositorios abrir y decidir cuándo conectarte con un servicio externo. Borrar el perfil local o sus copias no borra datos que hayas subido a un repositorio remoto o que ya tenga otro proveedor.

Quedan por confirmar el responsable legal, el domicilio, el correo de contacto y la fecha de vigencia. Antes de adoptar este aviso, hay que definir la jurisdicción aplicable, el canal para solicitudes de privacidad, las condiciones de retención y transferencias de los proveedores, y cómo ejercer los derechos aplicables de acceso, rectificación y supresión. Si corresponde Uruguay, la [URCDP explica los derechos de los titulares](https://www.gub.uy/unidad-reguladora-control-datos-personales/politicas-y-gestion/conoce-tus-derechos).
