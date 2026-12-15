# Conclave Studio Privacy Notice

**Draft for review · Effective date pending** · [Español](#aviso-de-privacidad-de-conclave-studio)

This notice covers the Conclave Studio desktop MVP. It explains what stays on your device and what external tools, sign-in providers and Git remotes receive. You can use Studio in local mode without linking a Studio identity.

## 1. Data Studio uses

| Data | Why Studio uses it and where it goes |
| --- | --- |
| Project files, prompts, generated changes and agent sessions | Studio works on the Git repositories you open. It reads project files to provide context and writes documents, changes and session history to the repository. When you run an agent, its runtime may send prompts, files and code context to its provider. |
| Recent repositories, onboarding and preferences | Studio saves them on your Mac so you can pick up where you left off. An upgrade from an earlier version can import recent repositories and onboarding state into your new local profile. |
| Optional Studio identity | When a configured identity provider is available, Studio opens the sign-in flow in your browser and requests basic profile information. The local profile stores the provider, issuer, account identifier and display name. The access token is used to look up the profile and is not written to the Studio profile. |
| Diagnostics and updates | The app keeps rotating error and warning logs on your Mac. It checks GitHub Releases for signed update information and downloads the installer archive when you choose to update. |
| Support messages | If you send feedback or ask for help, we use the information you choose to share to respond. Review any logs or attachments for information you want to keep private before sending them. |

## 2. AI agents, training and external services

Studio runs Claude Code or Codex on your Mac under the login you have configured in those tools. The desktop MVP does not train models on your repository, prompts or generated changes. How the runtime provider uses or retains anything it receives depends on your account, your provider settings and its policies.

The optional Google or GitHub connection, when enabled, identifies your Studio profile. Signing in through Studio requests a basic identity profile. It does not grant Studio access to your GitHub repositories or to Google services such as Drive or Gmail. Git remotes receive repository data when you or a tool with permission pushes it. Identity services, runtime providers and GitHub Releases handle their own requests and may process data in other countries.

## 3. Retention and deletion

Project files and session history remain in the repository under your control. Studio settings and the optional identity profile stay on the device until removed or overwritten. Studio rotates its local diagnostic log and keeps the three most recent local app-data backups created by its migration and update process. Copies in Git history, backups, remotes or external providers must be managed where they are stored.

## 4. Security

Studio verifies the signature of the desktop update manifest and the integrity of the update archive. Browser sign-in uses HTTPS. Access to your Mac, your Git repositories and any connected accounts is governed by the protections you set up for them.

## 5. Your choices and privacy requests

You choose which repositories to open, whether to run an agent and whether to link a Studio identity. Where applicable, you can ask the responsible operator for access, correction or deletion of personal data it holds about you. Questions about data held by an external provider should go to that provider.

## 6. Operator, contact and changes

The operator's legal name, address, privacy contact email and effective date must be confirmed before this notice is adopted. The published notice will identify how to send a privacy request. If the way Studio handles data changes, the notice will be updated with a new effective date.

<!-- studio:es -->
## Aviso de privacidad de Conclave Studio

**Borrador para revisión · Fecha de vigencia pendiente**

Este aviso cubre el MVP de escritorio de Conclave Studio. Explica qué queda en tu dispositivo y qué reciben las herramientas externas, los proveedores de identidad y los repositorios remotos. Podés usar Studio en modo local sin vincular una cuenta.

### 1. Qué datos usa Studio

| Datos | Para qué los usa Studio y dónde quedan |
| --- | --- |
| Archivos, instrucciones, cambios generados y sesiones de agentes | Studio trabaja sobre los repositorios Git que abrís. Lee archivos para dar contexto y guarda documentos, cambios e historial de sesiones en el repositorio. Al ejecutar un agente, su herramienta puede enviar instrucciones, archivos y contexto de código a su proveedor. |
| Repositorios recientes, configuración inicial y preferencias | Studio los guarda en tu Mac para que puedas retomar el trabajo. Si actualizás desde una versión anterior, puede importar los repositorios recientes y la configuración inicial al nuevo perfil local. |
| Identidad opcional de Studio | Cuando hay un proveedor configurado, Studio abre el inicio de sesión en el navegador y solicita un perfil básico. Guarda localmente el proveedor, el emisor, el identificador de cuenta y el nombre visible. Usa el token para consultar el perfil y no lo escribe en el perfil de Studio. |
| Diagnóstico y actualizaciones | La app conserva registros rotativos de errores y advertencias en tu Mac. Consulta GitHub Releases para obtener información firmada de actualizaciones y descarga el paquete cuando elegís instalarlo. |
| Mensajes a soporte | Si enviás comentarios o pedís ayuda, usamos la información que decidas compartir para responderte. Antes de enviar registros o archivos, revisá si contienen información que preferís mantener privada. |

### 2. Agentes de IA, entrenamiento y servicios externos

Studio ejecuta Claude Code o Codex en tu Mac con la sesión que configuraste en esas herramientas. El MVP de escritorio no entrena modelos con tu repositorio, tus instrucciones ni los cambios generados. El uso y la retención de los datos que reciba cada proveedor dependen de tu cuenta, tus ajustes y su política.

La conexión opcional de Google o GitHub, cuando esté habilitada, sirve para identificar tu perfil de Studio. El inicio de sesión solicita un perfil básico. No concede acceso a tus repositorios de GitHub ni a servicios de Google como Drive o Gmail. Los remotos Git reciben los datos que subas vos o una herramienta autorizada. Los proveedores de identidad, las herramientas de agentes y GitHub Releases gestionan sus propias solicitudes y pueden procesar datos en otros países.

### 3. Retención y eliminación

Los archivos y el historial de sesiones quedan en el repositorio que controlás. Los ajustes y el perfil de identidad opcional quedan en el dispositivo hasta que se eliminan o se reemplazan. Studio rota su registro de diagnóstico y conserva las tres copias locales más recientes de los datos de la app que genera al migrar o actualizar. Las copias en el historial de Git, los respaldos, los remotos y los proveedores externos se gestionan donde están guardadas.

### 4. Seguridad

Studio verifica la firma del manifiesto de actualización y la integridad del paquete descargado. El inicio de sesión en el navegador usa HTTPS. El acceso a tu Mac, tus repositorios y las cuentas conectadas depende de las protecciones que tengas configuradas para cada uno.

### 5. Tus opciones y solicitudes de privacidad

Vos elegís qué repositorios abrir, cuándo usar un agente y si querés vincular una cuenta. Cuando corresponda, podés pedirle al responsable acceso, rectificación o supresión de los datos personales que tenga sobre vos. Para gestionar los datos que conserva un proveedor externo, contactá a ese proveedor. Si corresponde la normativa uruguaya, consultá los [derechos explicados por la URCDP](https://www.gub.uy/unidad-reguladora-control-datos-personales/politicas-y-gestion/conoce-tus-derechos).

### 6. Responsable, contacto y cambios

Quedan por confirmar el nombre legal del responsable, el domicilio, el correo de privacidad y la fecha de vigencia. El aviso definitivo indicará dónde enviar consultas y solicitudes. Si cambia el tratamiento de datos, se actualizará el aviso y su fecha de vigencia.
