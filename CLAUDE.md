# conclave-sdd

Plugin de Claude Code + binario Rust `conclave` para ADRs y specs sin zonas grises.

- Decisiones: `docs/adr/`. Antes de tocar `src/`, `bin/`, `skills/` o `hooks/`, corré `conclave context <archivos>` y respetá las reglas.
- Alcance del MVP: `docs/specs/SPEC-0001-mvp-de-conclave-sdd.md`.
- Verificar un cambio: `cargo clippy --all-targets -- -D warnings && cargo test && bash scripts/e2e.sh && conclave check --all`.
- Mensajes al usuario en español rioplatense. Encabezados de templates en inglés (OpenSpec/Spec Kit los parsean).
- Sin dependencias de red en el binario (ADR-0001, R-0001-4).

## Code quality (sloplens)

- Nunca atrapes un error solo para ignorarlo o loguearlo y seguir; propagalo con contexto o manejalo explícitamente. (SL010)
- Mantené las funciones por debajo de 60 líneas; extraé pasos con nombre. (SL053)
