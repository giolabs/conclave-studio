mod config;
mod detect;
mod doc;
mod export;
mod index;
mod lint;
mod templates;
mod tui;
mod workflow;

use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use config::{Config, INDEX_FILE};
use console::style;
use doc::Kind;
use index::Index;
use serde_json::json;
use std::path::Path;
use std::process::ExitCode;

#[derive(Parser)]
#[command(
    name = "conclave",
    version,
    about = "ADR y specs sin zonas grises, para Claude Code y para vos.",
    long_about = "conclave arma una memoria local de los markdown del repo, crea ADRs y specs \
desde templates versionables, detecta zonas grises (preguntas abiertas y supuestos [?]) y \
corre los comandos Verify de los ADRs aceptados.\n\nEmpezá con `conclave init` y después `conclave learn`.",
    after_help = "Ejemplos:\n  conclave init\n  conclave new adr \"Paginación por cursor\"\n  conclave new spec \"Listado de pedidos\" --type feature\n  conclave lint --strict\n  conclave context src/api/orders.ts\n  conclave accept ADR-0001\n  conclave check"
)]
struct Cli {
    /// Salida JSON (la usa el agente).
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Configura el repo: detecta stack, framework SDD y harness, y arma la memoria.
    #[command(after_help = "Ejemplos:\n  conclave init            # wizard interactivo\n  conclave init --yes      # sin preguntas, valores detectados\n  conclave init --yes --lang en --team-mode team")]
    Init {
        /// No preguntar; usar lo detectado y los flags.
        #[arg(long)]
        yes: bool,
        /// Sobrescribir un config existente.
        #[arg(long)]
        force: bool,
        #[arg(long)]
        lang: Option<String>,
        /// solo | team
        #[arg(long)]
        team_mode: Option<String>,
    },
    /// Reconstruye la memoria local (.conclave/memory.idx) desde los markdown.
    Scan {
        #[arg(long)]
        quiet: bool,
    },
    /// Busca en la memoria local.
    #[command(after_help = "Ejemplo:\n  conclave search \"autenticación tokens\" --limit 5")]
    Search {
        query: Vec<String>,
        #[arg(long, default_value_t = 10)]
        limit: usize,
    },
    /// Crea un ADR, spec o sprint desde el template, con el próximo ID.
    #[command(after_help = "Ejemplos:\n  conclave new adr \"Cache de sesiones en Redis\"\n  conclave new spec \"Login falla con mayúsculas\" --type bug\n  conclave new sprint \"Sprint 12\"")]
    New {
        kind: Kind,
        title: Vec<String>,
        /// Para specs: feature | bug
        #[arg(long = "type", default_value = "feature")]
        spec_type: String,
    },
    /// Valida estructura y lista zonas grises. Sin paths, revisa todos los docs.
    #[command(after_help = "--strict falla también si quedan preguntas abiertas o supuestos [?].")]
    Lint {
        paths: Vec<String>,
        #[arg(long)]
        strict: bool,
    },
    /// Una persona acepta un ADR (o marca una spec ready / un sprint active). Requiere terminal interactiva.
    Accept { id: String },
    /// Corre los comandos `## Verify` de los ADRs aceptados.
    Check {
        /// Incluir también ADRs en proposed.
        #[arg(long)]
        all: bool,
    },
    /// Qué ADRs gobiernan estos archivos (según applies_to) y sus reglas.
    #[command(after_help = "Ejemplo:\n  conclave context src/api/orders.ts src/db/schema.ts")]
    Context { paths: Vec<String> },
    /// Tablero: ADRs, specs y sprints con su estado y zonas grises.
    Status {
        /// Una sola línea de resumen (la usa el hook de inicio de sesión).
        #[arg(long)]
        brief: bool,
    },
    /// Exporta una spec (y los ADRs de su `adrs:`) al framework SDD del repo: OpenSpec, Spec Kit o GSD.
    #[command(after_help = "Ejemplos:\n  conclave export SPEC-0003                 # al framework del config\n  conclave export SPEC-0003 --dry-run       # valida sin escribir\n  conclave export SPEC-0003 --to gsd --phase 4\n\nLa spec y sus ADRs no pueden tener zonas grises. Nunca pisa archivos que no generó conclave.")]
    Export {
        id: String,
        /// openspec | spec-kit | gsd. Por defecto, el `framework` del config.
        #[arg(long)]
        to: Option<String>,
        /// Valida y muestra qué archivos escribiría, sin escribir nada.
        #[arg(long)]
        dry_run: bool,
        /// Regenera un export anterior (solo archivos marcados por conclave).
        #[arg(long)]
        force: bool,
        /// GSD: número de fase. Por defecto, la siguiente.
        #[arg(long)]
        phase: Option<u32>,
    },
    /// Tutorial interactivo: cómo escribir un buen ADR y una buena spec.
    Learn,
    /// Tablero en vivo para una terminal al costado de Claude Code: docs, zonas grises e init.
    #[command(after_help = "Se actualiza solo cuando cambian los markdown. Pensado para un panel de tmux, la terminal del IDE o un ADE.\nSin config, arranca con el wizard de init. Requiere terminal interactiva.")]
    Tui,
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(&cli) {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(e) => {
            if cli.json {
                println!("{}", json!({"ok": false, "error": format!("{e:#}")}));
            } else {
                eprintln!("{} {e:#}", style("error:").red().bold());
            }
            ExitCode::from(2)
        }
    }
}

fn out(json: bool, value: serde_json::Value, human: impl FnOnce()) {
    if json {
        println!("{}", serde_json::to_string_pretty(&value).unwrap());
    } else {
        human();
    }
}

fn run(cli: &Cli) -> Result<bool> {
    let root = config::find_root();
    let j = cli.json;
    match &cli.cmd {
        Cmd::Init { yes, force, lang, team_mode } => init(&root, j, *yes, *force, lang.clone(), team_mode.clone()),
        Cmd::Scan { quiet } => {
            let idx = Index::build(&root)?;
            idx.save(&root)?;
            let kinds = |k| idx.of_kind(k).len();
            out(j, json!({"ok": true, "files": idx.docs.len(), "terms": idx.terms.len(), "adr": kinds(Kind::Adr), "spec": kinds(Kind::Spec), "sprint": kinds(Kind::Sprint), "index": INDEX_FILE}), || {
                if !quiet {
                    println!("{} {} markdown indexados ({} ADR, {} spec, {} sprint) → {}", style("✔").green(), idx.docs.len(), kinds(Kind::Adr), kinds(Kind::Spec), kinds(Kind::Sprint), INDEX_FILE);
                }
            });
            Ok(true)
        }
        Cmd::Search { query, limit } => {
            let q = query.join(" ");
            if q.trim().is_empty() {
                bail!("decime qué buscar: `conclave search \"texto\"`");
            }
            let idx = Index::load_or_build(&root)?;
            let hits = idx.search(&q, *limit);
            out(j, json!({"ok": true, "query": q, "hits": hits}), || {
                if hits.is_empty() {
                    println!("Sin resultados para \"{q}\".");
                }
                for h in &hits {
                    println!("{} {}  {}", style(format!("{:>4}", h.score)).dim(), style(&h.path).cyan(), h.title.as_deref().unwrap_or(""));
                    if !h.snippet.is_empty() {
                        println!("      {}", style(&h.snippet).dim());
                    }
                }
            });
            Ok(true)
        }
        Cmd::New { kind, title, spec_type } => new_doc(&root, j, *kind, &title.join(" "), spec_type),
        Cmd::Lint { paths, strict } => lint_cmd(&root, j, paths, *strict),
        Cmd::Accept { id } => accept(&root, j, id),
        Cmd::Check { all } => check(&root, j, *all),
        Cmd::Context { paths } => context(&root, j, paths),
        Cmd::Status { brief } => status(&root, j, *brief),
        Cmd::Export { id, to, dry_run, force, phase } => export_cmd(&root, j, id, to.as_deref(), *dry_run, *force, *phase),
        Cmd::Learn => learn(),
        Cmd::Tui => {
            if j || !interactive() {
                bail!("`conclave tui` necesita una terminal interactiva. Abrila en otro panel (tmux, la terminal del IDE) y corré `conclave tui` ahí.");
            }
            tui::run(&root)
        }
    }
}

fn interactive() -> bool {
    console::user_attended() && console::Term::stdout().is_term() && console::Term::stderr().is_term()
}

fn ensure_gitignore(root: &Path) -> Result<bool> {
    let p = root.join(".gitignore");
    let cur = std::fs::read_to_string(&p).unwrap_or_default();
    if cur.lines().any(|l| l.trim() == INDEX_FILE || l.trim() == "/.conclave/memory.idx") {
        return Ok(false);
    }
    let sep = if cur.is_empty() || cur.ends_with('\n') { "" } else { "\n" };
    std::fs::write(&p, format!("{cur}{sep}# memoria local de conclave (se regenera con `conclave scan`)\n{INDEX_FILE}\n"))?;
    Ok(true)
}

fn init(root: &Path, j: bool, yes: bool, force: bool, lang: Option<String>, team_mode: Option<String>) -> Result<bool> {
    if root.join(config::CONFIG_FILE).exists() && !force {
        bail!("este repo ya tiene {} — usá `conclave init --force` para rehacerlo", config::CONFIG_FILE);
    }
    let det = detect::run(root);
    let mut cfg = Config::defaults(&det.framework, det.stack.clone());
    if let Some(l) = lang {
        cfg.lang = l;
    }
    if let Some(t) = team_mode {
        if t != "solo" && t != "team" {
            bail!("--team-mode debe ser solo o team");
        }
        cfg.team_mode = t;
    }
    let wizard = !yes && !j && interactive();
    if wizard {
        init_wizard(root, &det, &mut cfg)?;
    }
    cfg.save(root)?;
    let gi = ensure_gitignore(root)?;
    let idx = Index::build(root)?;
    idx.save(root)?;
    out(j, json!({"ok": true, "config": cfg, "detected": det, "gitignore_updated": gi, "indexed_files": idx.docs.len()}), || {
        if !wizard {
            println!("{} config escrito en {} (framework: {}, stack: {})", style("✔").green(), config::CONFIG_FILE, cfg.framework, if cfg.stack.is_empty() { "-".into() } else { cfg.stack.join(", ") });
            println!("{} {} markdown en la memoria local", style("✔").green(), idx.docs.len());
        } else {
            let _ = cliclack::outro(format!("{} markdown en memoria. Seguí con {} o {}", idx.docs.len(), style("conclave learn").cyan(), style("/conclave-sdd:adr").cyan()));
        }
    });
    Ok(true)
}

fn init_wizard(root: &Path, det: &detect::Detection, cfg: &mut Config) -> Result<()> {
    cliclack::intro(style(" conclave init ").on_cyan().black())?;
    let found = format!(
        "Repo: {}\nStack: {}\nFramework SDD: {}\nHarness: {}",
        root.display(),
        if det.stack.is_empty() { "no detectado".into() } else { det.stack.join(", ") },
        det.framework,
        if det.harness.is_empty() { "ninguno (sin CLAUDE.md)".into() } else { det.harness.join(", ") }
    );
    cliclack::note("Esto encontré", found)?;
    if det.framework == "multiple" {
        cliclack::log::warning("Hay más de un framework SDD (openspec/, .specify/, .planning/). Elegí uno abajo.")?;
    }
    cfg.framework = cliclack::select("Framework SDD del repo")
        .initial_value(if det.framework == "multiple" { "none".to_string() } else { cfg.framework.clone() })
        .item("none".to_string(), "Ninguno", "docs/adr, docs/specs")
        .item("openspec".to_string(), "OpenSpec", "openspec/")
        .item("spec-kit".to_string(), "GitHub Spec Kit", ".specify/")
        .item("gsd".to_string(), "GSD", ".planning/")
        .interact()?;
    cfg.lang = cliclack::select("Idioma de la prosa (los encabezados quedan en inglés para que las herramientas SDD los lean)")
        .initial_value(cfg.lang.clone())
        .item("es".to_string(), "Español", "recomendado")
        .item("en".to_string(), "English", "")
        .interact()?;
    cfg.team_mode = cliclack::select("¿Quién usa conclave en este repo?")
        .initial_value(cfg.team_mode.clone())
        .item("solo".to_string(), "Solo yo", "")
        .item("team".to_string(), "Un equipo", "deciders y aprobación por PR")
        .interact()?;
    cfg.adr_dir = cliclack::input("Carpeta de ADRs").default_input(&cfg.adr_dir).interact()?;
    cfg.spec_dir = cliclack::input("Carpeta de specs").default_input(&cfg.spec_dir).interact()?;
    cfg.sprint_dir = cliclack::input("Carpeta de sprints").default_input(&cfg.sprint_dir).interact()?;
    cfg.sources = cliclack::multiselect("Fuentes que el agente puede usar para investigar")
        .initial_values(cfg.sources.clone())
        .item("docs".to_string(), "Docs oficiales versionadas", "Context7")
        .item("web".to_string(), "Búsqueda web", "")
        .item("repo".to_string(), "El repo", "código, lockfiles, git log")
        .item("github".to_string(), "GitHub issues y PRs", "")
        .item("tracker".to_string(), "Jira / Linear", "")
        .interact()?;
    Ok(())
}

fn next_id(root: &Path, cfg: &Config, kind: Kind) -> (String, String) {
    let prefix = cfg.prefix_for(kind);
    let mut max = 0u32;
    if let Ok(rd) = std::fs::read_dir(root.join(cfg.dir_for(kind))) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if let Some(rest) = name.strip_prefix(&format!("{prefix}-")) {
                let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(n) = digits.parse::<u32>() {
                    max = max.max(n);
                }
            }
        }
    }
    let num = format!("{:04}", max + 1);
    (format!("{prefix}-{num}"), num)
}

fn new_doc(root: &Path, j: bool, kind: Kind, title: &str, spec_type: &str) -> Result<bool> {
    let title = title.trim();
    if title.is_empty() {
        bail!("falta el título: `conclave new {} \"título\"`", kind.as_str());
    }
    if kind == Kind::Spec && spec_type != "feature" && spec_type != "bug" {
        bail!("--type debe ser feature o bug");
    }
    let cfg = Config::load(root)?;
    let (id, num) = next_id(root, &cfg, kind);
    let slug = templates::slugify(title);
    let rel = format!("{}/{}-{}.md", cfg.dir_for(kind).trim_end_matches('/'), id, slug);
    let path = root.join(&rel);
    if path.exists() {
        bail!("{rel} ya existe");
    }
    std::fs::create_dir_all(path.parent().unwrap())?;
    let body = templates::render(kind, &cfg.lang, &templates::Vars { id: &id, num: &num, title, date: &doc::today(), spec_type });
    std::fs::write(&path, body)?;
    out(j, json!({"ok": true, "id": id, "path": rel}), || {
        println!("{} {} creado en {}", style("✔").green(), style(&id).bold(), style(&rel).cyan());
        println!("  Completá cada {} y vaciá {} antes de aceptar. `conclave lint {}` te dice qué falta.", style("[?]").yellow(), style("## Open questions").bold(), rel);
    });
    Ok(true)
}

fn docs_to_lint(root: &Path, paths: &[String]) -> Result<Vec<doc::Doc>> {
    if paths.is_empty() {
        let idx = Index::build(root)?;
        idx.save(root)?;
        return Ok(idx.docs.into_values().filter(|d| d.kind.is_some()).collect());
    }
    paths
        .iter()
        .map(|p| {
            let raw = std::fs::read_to_string(p).with_context(|| format!("no puedo leer {p}"))?;
            Ok(doc::parse(p, &raw))
        })
        .collect()
}

fn lint_cmd(root: &Path, j: bool, paths: &[String], strict: bool) -> Result<bool> {
    let docs = docs_to_lint(root, paths)?;
    let reports: Vec<lint::Report> = docs.iter().map(lint::check).collect();
    let ok = reports.iter().all(|r| r.ok(strict));
    out(j, json!({"ok": ok, "strict": strict, "reports": reports}), || {
        if reports.is_empty() {
            println!("No hay ADRs, specs ni sprints todavía. Creá uno con `conclave new adr \"título\"`.");
        }
        for r in &reports {
            let mark = if !r.errors.is_empty() { style("✖").red() } else if !r.blockers.is_empty() { style("●").yellow() } else { style("✔").green() };
            println!("{mark} {} {}", style(r.id.as_deref().unwrap_or("?")).bold(), style(&r.path).dim());
            for e in &r.errors {
                println!("    {} {e}", style("error").red());
            }
            for b in &r.blockers {
                println!("    {} {b}", style("gris ").yellow());
            }
        }
        if !reports.is_empty() {
            let grey: usize = reports.iter().map(|r| r.blockers.len()).sum();
            println!("\n{} docs, {} con errores, {} zonas grises{}", reports.len(), reports.iter().filter(|r| !r.errors.is_empty()).count(), grey, if strict { " (strict)" } else { "" });
        }
    });
    Ok(ok)
}

fn find_by_id<'a>(idx: &'a Index, id: &str) -> Result<&'a doc::Doc> {
    idx.docs
        .values()
        .find(|d| d.id.as_deref().map(|x| x.eq_ignore_ascii_case(id)).unwrap_or(false))
        .with_context(|| format!("no encuentro {id} en la memoria (¿corriste `conclave scan`?)"))
}

fn accept(root: &Path, j: bool, id: &str) -> Result<bool> {
    let idx = Index::build(root)?;
    idx.save(root)?;
    let d = find_by_id(&idx, id)?;
    let kind = d.kind.context("el documento no tiene `kind`")?;
    let (from, to) = workflow::transition(kind);
    if d.status.as_deref() != Some(from) {
        bail!("{id} está en `{}`; solo se pasa de `{from}` a `{to}`", d.status.as_deref().unwrap_or("?"));
    }
    let report = lint::check(d);
    if !report.errors.is_empty() || !report.blockers.is_empty() {
        out(j, json!({"ok": false, "id": id, "reason": "grey_zones", "report": report}), || {
            println!("{} {id} no se puede pasar a `{to}` todavía:", style("✖").red());
            for e in report.errors.iter().chain(report.blockers.iter()) {
                println!("    - {e}");
            }
        });
        return Ok(false);
    }
    if j || !interactive() {
        bail!("`conclave accept` lo corre una persona en una terminal interactiva. El agente deja los docs en `{from}`; pedile al humano que corra `conclave accept {id}`.");
    }
    let ok = cliclack::confirm(format!("¿Pasar {id} a `{to}`? {}", if kind == Kind::Adr { "Queda en versión 1.0.0 e inmutable; para cambiar la decisión se crea un ADR nuevo." } else { "" }))
        .initial_value(false)
        .interact()?;
    if !ok {
        println!("Sin cambios.");
        return Ok(true);
    }
    workflow::promote(root, d)?;
    println!("{} {id} → {to}", style("✔").green());
    Ok(true)
}

fn check(root: &Path, j: bool, all: bool) -> Result<bool> {
    let idx = Index::build(root)?;
    idx.save(root)?;
    let mut results = Vec::new();
    for d in idx.of_kind(Kind::Adr) {
        let st = d.status.as_deref().unwrap_or("");
        if !(st == "accepted" || (all && st == "proposed")) {
            continue;
        }
        for cmd in &d.verify {
            let o = std::process::Command::new("sh").arg("-c").arg(cmd).current_dir(root).output().with_context(|| format!("no pude ejecutar `{cmd}`"))?;
            let tail = |b: &[u8]| String::from_utf8_lossy(b).lines().rev().take(10).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join("\n");
            results.push(json!({"id": d.id, "path": d.path, "command": cmd, "ok": o.status.success(), "code": o.status.code(), "stdout": tail(&o.stdout), "stderr": tail(&o.stderr)}));
        }
    }
    let ok = results.iter().all(|r| r["ok"] == true);
    out(j, json!({"ok": ok, "results": results}), || {
        if results.is_empty() {
            println!("No hay ADRs {} con comandos Verify.", if all { "aceptados ni propuestos" } else { "aceptados" });
        }
        for r in &results {
            let mark = if r["ok"] == true { style("✔").green() } else { style("✖").red() };
            println!("{mark} {} {}", style(r["id"].as_str().unwrap_or("?")).bold(), r["command"].as_str().unwrap_or(""));
            if r["ok"] != true {
                for s in [r["stdout"].as_str().unwrap_or(""), r["stderr"].as_str().unwrap_or("")] {
                    for l in s.lines() {
                        println!("    {}", style(l).dim());
                    }
                }
            }
        }
    });
    Ok(ok)
}

fn context(root: &Path, j: bool, paths: &[String]) -> Result<bool> {
    if paths.is_empty() {
        bail!("pasame uno o más archivos: `conclave context src/x.ts`");
    }
    let idx = Index::load_or_build(root)?;
    let rels: Vec<String> = paths
        .iter()
        .map(|p| {
            let abs = std::fs::canonicalize(p).unwrap_or_else(|_| Path::new(p).to_path_buf());
            let r = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
            abs.strip_prefix(&r).map(|x| x.to_string_lossy().replace('\\', "/")).unwrap_or_else(|_| p.trim_start_matches("./").to_string())
        })
        .collect();
    let mut matched = Vec::new();
    for d in idx.of_kind(Kind::Adr) {
        if matches!(d.status.as_deref(), Some("superseded") | Some("rejected")) {
            continue;
        }
        let globs = d.fm("applies_to").unwrap_or("");
        let mut b = globset::GlobSetBuilder::new();
        for g in globs.split(',').map(str::trim).filter(|g| !g.is_empty()) {
            if let Ok(glob) = globset::Glob::new(g) {
                b.add(glob);
            }
        }
        let set = b.build()?;
        let files: Vec<&String> = rels.iter().filter(|r| set.is_match(r.as_str())).collect();
        if !files.is_empty() {
            matched.push(json!({"id": d.id, "title": d.title, "status": d.status, "path": d.path, "files": files, "rules": d.rules}));
        }
    }
    out(j, json!({"ok": true, "files": rels, "adrs": matched}), || {
        if matched.is_empty() {
            println!("Ningún ADR gobierna esos archivos.");
        }
        for m in &matched {
            println!("{} {} {}", style(m["id"].as_str().unwrap_or("?")).bold(), m["title"].as_str().unwrap_or(""), style(format!("[{}]", m["status"].as_str().unwrap_or(""))).dim());
            for r in m["rules"].as_array().into_iter().flatten() {
                println!("    {}", r.as_str().unwrap_or(""));
            }
        }
    });
    Ok(true)
}

fn status(root: &Path, j: bool, brief: bool) -> Result<bool> {
    let idx = Index::build(root)?;
    idx.save(root)?;
    let mut rows = Vec::new();
    for kind in [Kind::Adr, Kind::Spec, Kind::Sprint] {
        for d in idx.of_kind(kind) {
            let r = lint::check(d);
            rows.push(json!({"kind": kind.as_str(), "id": d.id, "title": d.title, "status": d.status, "path": d.path, "errors": r.errors.len(), "grey_zones": r.blockers.len()}));
        }
    }
    if brief && !j {
        let n = |k: &str| rows.iter().filter(|r| r["kind"] == k).count();
        let grey: u64 = rows.iter().map(|r| r["grey_zones"].as_u64().unwrap_or(0)).sum();
        println!("conclave: {} ADR, {} spec, {} sprint en este repo, {grey} zonas grises. Antes de editar archivos, `conclave --json context <archivos>` dice qué ADRs aplican.", n("adr"), n("spec"), n("sprint"));
        return Ok(true);
    }
    out(j, json!({"ok": true, "docs": rows}), || {
        if rows.is_empty() {
            println!("Todavía no hay documentos. Probá `conclave new adr \"título\"` o `conclave learn`.");
            return;
        }
        let mut last = "";
        for r in &rows {
            let k = r["kind"].as_str().unwrap_or("");
            if k != last {
                println!("\n{}", style(k.to_uppercase()).bold().underlined());
                last = k;
            }
            let grey = r["grey_zones"].as_u64().unwrap_or(0);
            let err = r["errors"].as_u64().unwrap_or(0);
            let flag = if err > 0 { style(format!("{err} error")).red().to_string() } else if grey > 0 { style(format!("{grey} gris")).yellow().to_string() } else { style("limpio").green().to_string() };
            println!("  {:<12} {:<10} {:<10} {}", r["id"].as_str().unwrap_or("?"), r["status"].as_str().unwrap_or("?"), flag, r["title"].as_str().unwrap_or(""));
        }
    });
    Ok(true)
}

fn export_cmd(root: &Path, j: bool, id: &str, to: Option<&str>, dry_run: bool, force: bool, phase: Option<u32>) -> Result<bool> {
    let framework = match to {
        Some(f) => f.to_string(),
        None => Config::load(root).map(|c| c.framework).unwrap_or_else(|_| detect::framework(root)),
    };
    if !export::FRAMEWORKS.contains(&framework.as_str()) {
        bail!("framework `{framework}`: no sé a cuál exportar. Usá --to {}", export::FRAMEWORKS.join("|"));
    }
    if phase.is_some() && framework != "gsd" {
        bail!("--phase solo aplica a GSD");
    }
    let idx = Index::build(root)?;
    idx.save(root)?;
    let d = find_by_id(&idx, id)?;
    if d.kind != Some(Kind::Spec) {
        bail!("{id} no es una spec: se exporta una spec y viajan los ADRs de su `adrs:`");
    }
    // R-0002-1: nothing with grey zones leaves conclave.
    let mut errors = Vec::new();
    let mut adrs = Vec::new();
    let mut sources = vec![d];
    for a in d.fm("adrs").unwrap_or("").split(',').map(str::trim).filter(|a| !a.is_empty()) {
        let ad = find_by_id(&idx, a)?;
        if matches!(ad.status.as_deref(), Some("superseded") | Some("rejected")) {
            errors.push(format!("{a} está `{}`: sacalo de `adrs:` o apuntá al que lo reemplaza", ad.status.as_deref().unwrap_or("")));
        }
        sources.push(ad);
        adrs.push(export::adr_from(ad));
    }
    for s in &sources {
        let r = lint::check(s);
        let sid = s.id.as_deref().unwrap_or("?");
        errors.extend(r.errors.iter().map(|e| format!("{sid}: {e}")));
        errors.extend(r.blockers.iter().map(|b| format!("{sid}: {b}")));
    }
    let spec = export::spec_from(d);
    let capability = d.fm("capability").map(str::to_string).unwrap_or_else(|| templates::slugify(&spec.title));
    let mut plan = export::plan(root, &framework, &spec, &adrs, &capability, phase);
    if framework == "openspec" && d.fm("capability").is_none() {
        plan.warnings.push(format!("sin `capability:` en el frontmatter uso `{capability}`; OpenSpec recomienda nombrar la capacidad, no el cambio"));
    }
    errors.append(&mut plan.errors);
    if !dry_run {
        errors.extend(export::conflicts(root, &plan, id, force));
    }
    let ok = errors.is_empty();
    // R-0002-2: all or nothing.
    let written = ok && !dry_run;
    if written {
        export::write(root, &plan)?;
    }
    let paths: Vec<&str> = plan.files.iter().map(|f| f.path.as_str()).collect();
    let files = if dry_run { json!(plan.files) } else { json!(paths) };
    out(j, json!({"ok": ok, "id": id, "framework": framework, "dir": plan.dir, "written": written, "files": files, "errors": errors, "warnings": plan.warnings}), || {
        if !ok {
            println!("{} {id} no se puede exportar a {framework}:", style("✖").red());
            for e in &errors {
                println!("    - {e}");
            }
        } else {
            let verb = if written { "escrito" } else { "válido, sin escribir (--dry-run)" };
            println!("{} {id} → {framework} ({verb})", style("✔").green());
            for p in &paths {
                println!("    {}", style(p).cyan());
            }
        }
        for w in &plan.warnings {
            println!("    {} {w}", style("aviso").yellow());
        }
    });
    Ok(ok)
}

fn learn() -> Result<bool> {
    let steps: &[(&str, &str)] = &[
        ("1 · Qué es un ADR", "Un ADR registra UNA decisión de arquitectura: qué decidimos, por qué y qué reglas salen de eso.\nNo es un plan ni un diseño. Es corto (menos de 80 líneas) y una vez aceptado no se edita: si la decisión cambia, se escribe otro ADR que lo reemplaza."),
        ("2 · Reglas y Verify", "Las reglas usan MUST / MUST NOT / SHOULD y tienen ID (R-0001-1).\nCada regla se tiene que poder comprobar. En `## Verify` va un comando que sale con 0 si se cumple, por ejemplo:\n  ! grep -rn \"offset\" src/api\n`conclave check` corre esos comandos en cada ADR aceptado."),
        ("3 · applies_to", "En el frontmatter, `applies_to` lista los archivos que gobierna el ADR (globs).\nAsí el agente carga solo los ADRs que importan: `conclave context src/api/orders.ts` te muestra cuáles aplican."),
        ("4 · Qué es una spec", "Una spec describe UN cambio: una feature o un bug.\nTiene el porqué de negocio, el alcance y lo que no entra, las reglas de negocio, requisitos con escenarios GIVEN/WHEN/THEN y tareas que terminan en un comando de verificación.\nLos encabezados están en inglés para que OpenSpec y Spec Kit los entiendan."),
        ("5 · Zonas grises", "Todo lo que el agente supone se marca con [?]. Todo lo que no se sabe va en `## Open questions`.\n`conclave lint` los lista. Mientras quede alguno, el ADR no se puede aceptar ni la spec pasar a ready."),
        ("6 · Quién decide", "El agente propone; vos decidís. Solo una persona en una terminal puede correr `conclave accept ADR-0001`.\nEn Claude Code usá /conclave-sdd:adr, /conclave-sdd:spec y /conclave-sdd:sprint para redactar en rondas cortas."),
    ];
    if !interactive() {
        for (t, b) in steps {
            println!("## {t}\n{b}\n");
        }
        return Ok(true);
    }
    cliclack::intro(style(" conclave learn ").on_cyan().black())?;
    for (i, (t, b)) in steps.iter().enumerate() {
        cliclack::note(t, b)?;
        if i + 1 < steps.len() && !cliclack::confirm("¿Seguimos?").initial_value(true).interact()? {
            cliclack::outro("Cuando quieras retomás con `conclave learn`.")?;
            return Ok(true);
        }
    }
    cliclack::outro(format!("Listo. Probá {}", style("conclave new adr \"mi primera decisión\"").cyan()))?;
    Ok(true)
}
