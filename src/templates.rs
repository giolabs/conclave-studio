//! Document templates. Headings and frontmatter keys stay in English so SDD tools
//! (OpenSpec, Spec Kit) can parse them; the guidance comments follow `lang`.

use crate::doc::Kind;

const ADR_ES: &str = r#"---
kind: adr
id: {{id}}
status: proposed        # proposed | accepted | superseded | rejected — solo una persona acepta (`conclave accept`)
version: 0.1.0          # semver mientras está en proposed; al aceptar pasa a 1.0.0 y queda inmutable
date: {{date}}
deciders: []
applies_to: []          # globs que gobierna, ej. ["src/api/**"]. El agente solo carga este ADR al tocar esos paths
supersedes: []
specs: []
---
# {{id}}: {{title}}

## Context
<!-- Máx. 5 líneas. Solo hechos, cada uno con su fuente (link versionado, archivo, comando). -->
- [?] Hecho que fuerza la decisión.

## Decision
<!-- Una o dos frases: "Usamos X para Y". -->
[?] Decisión.

## Rules
<!-- Una regla por línea, MUST / MUST NOT / SHOULD, con ID estable. Si no se puede verificar, no es una regla. -->
- R-{{num}}-1 MUST [?]

## Verify
<!-- Cada comando debe salir con código 0 cuando las reglas se cumplen. `conclave check` los corre. -->
```bash
true
```

## Alternatives
<!-- Una línea por opción descartada y por qué. Incluí "no hacer nada". -->
- [?] Opción: descartada porque ...

## Consequences
<!-- Al menos una mala. Una decisión sin costo no fue analizada. -->
- Bueno: [?]
- Malo: [?]

## Out of scope
<!-- Lo que este ADR NO decide, para que nadie lo suponga. -->
- [?]

## Open questions
<!-- Debe quedar vacía (o todo tildado [x]) para aceptar. -->
- [ ] [?]
"#;

const ADR_EN: &str = r#"---
kind: adr
id: {{id}}
status: proposed        # proposed | accepted | superseded | rejected — only a person accepts (`conclave accept`)
version: 0.1.0          # semver while proposed; accepting sets 1.0.0 and freezes it
date: {{date}}
deciders: []
applies_to: []          # globs this decision governs, e.g. ["src/api/**"]
supersedes: []
specs: []
---
# {{id}}: {{title}}

## Context
<!-- Max 5 lines. Facts only, each with its source (versioned link, file, command). -->
- [?] Fact that forces the decision.

## Decision
<!-- One or two sentences: "We use X for Y". -->
[?] Decision.

## Rules
<!-- One rule per line, MUST / MUST NOT / SHOULD, with a stable ID. If it can't be verified, it isn't a rule. -->
- R-{{num}}-1 MUST [?]

## Verify
<!-- Each command must exit 0 when the rules hold. `conclave check` runs them. -->
```bash
true
```

## Alternatives
<!-- One line per rejected option and why. Include "do nothing". -->
- [?] Option: rejected because ...

## Consequences
<!-- At least one bad one. -->
- Good: [?]
- Bad: [?]

## Out of scope
- [?]

## Open questions
<!-- Must be empty (or all checked [x]) to accept. -->
- [ ] [?]
"#;

const SPEC_ES: &str = r#"---
kind: spec
id: {{id}}
type: {{spec_type}}           # feature | bug
status: draft           # draft | ready | done — no pasa a ready con preguntas abiertas o [?]
date: {{date}}
adrs: []                # ADRs que esta spec respeta
---
# {{id}}: {{title}}

## Why
<!-- Problema de negocio en 2 o 3 líneas. Para un bug: qué ve el usuario y desde cuándo. -->
[?]

## Scope
<!-- Qué entra. -->
- [?]

### Non-goals
<!-- Qué NO entra. -->
- [?]

## Business rules
<!-- Reglas del dominio, numeradas, en lenguaje de negocio. -->
1. BR-1: [?]

## Requirements
<!-- Encabezados en inglés: OpenSpec los parsea. Cada requisito con al menos un escenario. -->
### Requirement: [?]
The system SHALL [?].

#### Scenario: [?]
- **GIVEN** [?]
- **WHEN** [?]
- **THEN** [?]

## Tasks
<!-- Pasos chicos y ordenados; cada uno termina con un comando que prueba que está hecho. -->
1. [?] → verify: `[?]`

## Open questions
<!-- Debe quedar vacía para pasar a ready. -->
- [ ] [?]
"#;

const SPEC_EN: &str = r#"---
kind: spec
id: {{id}}
type: {{spec_type}}           # feature | bug
status: draft           # draft | ready | done — cannot be ready with open questions or [?]
date: {{date}}
adrs: []
---
# {{id}}: {{title}}

## Why
<!-- Business problem in 2-3 lines. For a bug: what the user sees and since when. -->
[?]

## Scope
- [?]

### Non-goals
- [?]

## Business rules
1. BR-1: [?]

## Requirements
### Requirement: [?]
The system SHALL [?].

#### Scenario: [?]
- **GIVEN** [?]
- **WHEN** [?]
- **THEN** [?]

## Tasks
<!-- Small ordered steps, each ending with a command that proves it's done. -->
1. [?] → verify: `[?]`

## Open questions
- [ ] [?]
"#;

const SPRINT_ES: &str = r#"---
kind: sprint
id: {{id}}
status: planned         # planned | active | closed
start: {{date}}
end: "[?]"
capacity: "[?]"        # puntos o días-persona disponibles
---
# {{id}}: {{title}}

## Goal
<!-- Una frase: qué valor queda entregado al cerrar el sprint. -->
[?]

## Specs
<!-- En orden de prioridad. Solo specs en estado ready. -->
| Spec | Estimate | Owner |
|---|---|---|
| [?] | [?] | [?] |

## Risks
- [?]

## Open questions
- [ ] [?]
"#;

const SPRINT_EN: &str = r#"---
kind: sprint
id: {{id}}
status: planned         # planned | active | closed
start: {{date}}
end: "[?]"
capacity: "[?]"
---
# {{id}}: {{title}}

## Goal
[?]

## Specs
<!-- Priority order. Only specs in ready status. -->
| Spec | Estimate | Owner |
|---|---|---|
| [?] | [?] | [?] |

## Risks
- [?]

## Open questions
- [ ] [?]
"#;

const IDEA_ES: &str = r#"---
kind: idea
id: {{id}}
status: draft           # draft | ready | dropped
created: {{date}}
---
# {{id}}: {{title}}

## Problem
<!-- Qué duele hoy y a quién. Sin soluciones todavía. -->
[?]

## Users
<!-- Quién lo usa y en qué momento. -->
- [?]

## Outcome
<!-- Cómo sabremos que funcionó: un resultado observable. -->
[?]

## Out of scope
- [?]

## Open questions
- [ ] [?]
"#;

const IDEA_EN: &str = r#"---
kind: idea
id: {{id}}
status: draft           # draft | ready | dropped
created: {{date}}
---
# {{id}}: {{title}}

## Problem
<!-- What hurts today, and for whom. No solutions yet. -->
[?]

## Users
<!-- Who uses it, and when. -->
- [?]

## Outcome
<!-- How we will know it worked: one observable result. -->
[?]

## Out of scope
- [?]

## Open questions
- [ ] [?]
"#;

pub struct Vars<'a> {
    pub id: &'a str,
    pub num: &'a str,
    pub title: &'a str,
    pub date: &'a str,
    pub spec_type: &'a str,
}

pub fn render(kind: Kind, lang: &str, v: &Vars) -> String {
    let es = lang.starts_with("es");
    let tpl = match (kind, es) {
        (Kind::Idea, true) => IDEA_ES,
        (Kind::Idea, false) => IDEA_EN,
        (Kind::Adr, true) => ADR_ES,
        (Kind::Adr, false) => ADR_EN,
        (Kind::Spec, true) => SPEC_ES,
        (Kind::Spec, false) => SPEC_EN,
        (Kind::Sprint, true) => SPRINT_ES,
        (Kind::Sprint, false) => SPRINT_EN,
    };
    tpl.replace("{{id}}", v.id)
        .replace("{{num}}", v.num)
        .replace("{{title}}", v.title)
        .replace("{{date}}", v.date)
        .replace("{{spec_type}}", v.spec_type)
}

/// Sections each kind must have, in order of appearance.
pub fn required_sections(kind: Kind) -> &'static [&'static str] {
    match kind {
        Kind::Idea => &["Problem", "Users", "Outcome", "Out of scope", "Open questions"],
        Kind::Adr => &["Context", "Decision", "Rules", "Verify", "Alternatives", "Consequences", "Out of scope", "Open questions"],
        Kind::Spec => &["Why", "Scope", "Business rules", "Requirements", "Tasks", "Open questions"],
        Kind::Sprint => &["Goal", "Specs", "Risks", "Open questions"],
    }
}

pub fn slugify(title: &str) -> String {
    let mut out = String::new();
    for c in title.to_lowercase().chars() {
        let c = match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out = out.trim_end_matches('-');
    out.chars().take(60).collect::<String>().trim_end_matches('-').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc;

    #[test]
    fn fresh_templates_parse_and_carry_markers() {
        for kind in Kind::ALL {
            for lang in ["es", "en"] {
                let raw = render(kind, lang, &Vars { id: "X-0001", num: "0001", title: "Title", date: "2026-12-10", spec_type: "feature" });
                let d = doc::parse("x.md", &raw);
                assert_eq!(d.kind, Some(kind), "{kind:?} {lang}");
                assert_eq!(d.id.as_deref(), Some("X-0001"));
                for s in required_sections(kind) {
                    assert!(d.headings.iter().any(|h| h == s), "{kind:?}/{lang} missing {s}");
                }
                assert!(!d.assumptions.is_empty(), "new docs start with [?] markers");
                assert_eq!(d.open_questions.len(), 1);
            }
        }
    }

    #[test]
    fn slugs() {
        assert_eq!(slugify("Paginación por cursor en la API!"), "paginacion-por-cursor-en-la-api");
    }
}
