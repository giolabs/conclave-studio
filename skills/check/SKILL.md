---
name: check
description: Revisa el cambio actual contra las reglas de los ADRs que aplican y corre sus comandos Verify. Usar con "/conclave-sdd:check", "revisá que respete los ADR", antes de abrir un PR, o después de implementar una spec.
---

# Check contra ADRs

1. Archivos tocados: `git diff --name-only HEAD` (más `git diff --name-only --cached`). Si no hay cambios, usá los archivos que el usuario nombre.
2. `conclave --json context <archivos>`: ADRs que gobiernan esos archivos y sus reglas.
3. Leé el diff y revisá cada regla MUST / MUST NOT contra él. Citá la regla por su ID (R-NNNN-k) y la línea del diff.
4. `conclave --json check`: corre los Verify de los ADRs aceptados. Un comando que falla es una violación, con su salida.
5. Reportá en una tabla: regla, estado (cumple / viola / no aplica), evidencia. Sin violaciones, decilo en una línea.
6. No arregles nada sin que te lo pidan. Si el usuario quiere cambiar una regla, eso es un ADR nuevo que reemplaza al anterior.
