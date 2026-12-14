//! The `conclave` command line. It lives in the library so that Conclave Studio can carry
//! the same command inside its own executable.

#[path = "tui/mod.rs"]
mod tui;

use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use conclave::{architecture, config, detect, doc, export, import, index, lint, templates, verify, workflow};
use config::{Config, INDEX_FILE};
use console::style;
use doc::Kind;
use index::Index;
use serde_json::json;
use std::path::Path;

#[derive(Parser)]
#[command(
    name = "conclave",
    version,
    about = "ADRs and specs with no grey zones, for Claude Code and for you.",
    long_about = "conclave builds a local memory of the repo's markdown, creates ADRs and specs \
from versionable templates, detects grey zones (open questions and [?] assumptions) and \
runs the Verify commands of accepted ADRs.\n\nStart with `conclave init` and then `conclave learn`.",
    after_help = "Examples:\n  conclave init\n  conclave new adr \"Cursor pagination\"\n  conclave new spec \"Order list\" --type feature\n  conclave lint --strict\n  conclave context src/api/orders.ts\n  conclave accept ADR-0001\n  conclave check"
)]
struct Cli {
    /// JSON output (used by the agent).
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Set up the repo: detect stack, SDD framework and harness, and build the memory.
    #[command(after_help = "Examples:\n  conclave init            # interactive wizard\n  conclave init --yes      # no questions, detected values\n  conclave init --yes --lang en --team-mode team")]
    Init {
        /// Do not ask; use the detected values and the flags.
        #[arg(long)]
        yes: bool,
        /// Overwrite an existing config.
        #[arg(long)]
        force: bool,
        #[arg(long)]
        lang: Option<String>,
        /// solo | team
        #[arg(long)]
        team_mode: Option<String>,
    },
    /// Rebuild the local memory (.conclave/memory.idx) from the markdown files.
    Scan {
        #[arg(long)]
        quiet: bool,
    },
    /// Model a local layered NestJS application and write .conclave/architecture.json.
    Arch {
        /// Verify one ADR's architecture rules against the current imports.
        #[arg(long)]
        check: Option<String>,
    },
    /// Search the local memory.
    #[command(after_help = "Example:\n  conclave search \"authentication tokens\" --limit 5")]
    Search {
        query: Vec<String>,
        #[arg(long, default_value_t = 10)]
        limit: usize,
    },
    /// Create an idea, ADR, spec or sprint from the template, with the next ID.
    #[command(after_help = "Examples:\n  conclave new idea \"Offline mode for the mobile app\"\n  conclave new adr \"Session cache in Redis\"\n  conclave new spec \"Login fails with uppercase letters\" --type bug\n  conclave new sprint \"Sprint 12\"")]
    New {
        kind: Kind,
        title: Vec<String>,
        /// Para specs: feature | bug
        #[arg(long = "type", default_value = "feature")]
        spec_type: String,
    },
    /// Validate structure and list grey zones. Without paths, checks every doc.
    #[command(after_help = "--strict also fails when open questions or [?] assumptions remain.")]
    Lint {
        paths: Vec<String>,
        #[arg(long)]
        strict: bool,
    },
    /// A person accepts an ADR (or marks an idea or spec ready / a sprint active). Requires an interactive terminal.
    Accept { id: String },
    /// Run the `## Verify` commands of accepted ADRs, or of one ADR by id.
    #[command(after_help = "Examples:\n  conclave check              # every accepted ADR\n  conclave check --all        # accepted and proposed\n  conclave check ADR-0003     # one ADR, whatever its status")]
    Check {
        /// Only this ADR (any status).
        id: Option<String>,
        /// Also include proposed ADRs.
        #[arg(long, conflicts_with = "id")]
        all: bool,
    },
    /// Which ADRs govern these files (by applies_to) and their rules.
    #[command(after_help = "Ejemplo:\n  conclave context src/api/orders.ts src/db/schema.ts")]
    Context { paths: Vec<String> },
    /// Dashboard: ADRs, specs and sprints with their status and grey zones.
    Status {
        /// A single summary line (used by the session start hook).
        #[arg(long)]
        brief: bool,
    },
    /// Export a spec (and the ADRs in its `adrs:`) to the repo's SDD framework: OpenSpec, Spec Kit or GSD.
    #[command(after_help = "Examples:\n  conclave export SPEC-0003                 # to the configured framework\n  conclave export SPEC-0003 --dry-run       # validate without writing\n  conclave export SPEC-0003 --to gsd --phase 4\n\nThe spec and its ADRs cannot have grey zones. It never overwrites files that conclave did not generate.")]
    Export {
        id: String,
        /// openspec | spec-kit | gsd. Defaults to the config's `framework`.
        #[arg(long)]
        to: Option<String>,
        /// Validate and show which files would be written, without writing anything.
        #[arg(long)]
        dry_run: bool,
        /// Regenerate a previous export (only files marked by conclave).
        #[arg(long)]
        force: bool,
        /// GSD: phase number. Defaults to the next one.
        #[arg(long)]
        phase: Option<u32>,
    },
    /// Convert another tool's documents into conclave documents, once.
    #[command(after_help = "Examples:\n  conclave import scrum --dry-run   # list what would be written\n  conclave import scrum             # write the new documents\n\nThe source files stay untouched. Nothing lands in a final status: a person accepts the documents again.")]
    Import {
        /// Where the documents come from: `scrum` (the Scrum Conclave plugin's `conclave/` folder).
        from: String,
        /// Show what would be written, without writing anything.
        #[arg(long)]
        dry_run: bool,
        /// Write again documents imported before from the same source.
        #[arg(long)]
        force: bool,
    },
    /// Interactive tutorial: how to write a good ADR and a good spec.
    Learn,
    /// Live dashboard for a terminal next to Claude Code: docs, grey zones and init.
    #[command(after_help = "Refreshes on its own when the markdown files change. Meant for a tmux pane, the IDE terminal or an ADE.\nWithout a config, it starts with the init wizard. Requires an interactive terminal.")]
    Tui,
}

/// Run the command line of this process. Returns its exit code: 0 ok, 1 findings, 2 error.
pub fn main() -> u8 {
    let cli = Cli::parse();
    match run(&cli) {
        Ok(true) => 0,
        Ok(false) => 1,
        Err(e) => {
            if cli.json {
                println!("{}", json!({"ok": false, "error": format!("{e:#}")}));
            } else {
                eprintln!("{} {e:#}", style("error:").red().bold());
            }
            2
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
            out(j, json!({"ok": true, "files": idx.docs.len(), "terms": idx.terms.len(), "idea": kinds(Kind::Idea), "adr": kinds(Kind::Adr), "spec": kinds(Kind::Spec), "sprint": kinds(Kind::Sprint), "index": INDEX_FILE}), || {
                if !quiet {
                    println!("{} {} markdown files indexed ({} idea, {} ADR, {} spec, {} sprint) → {}", style("✔").green(), idx.docs.len(), kinds(Kind::Idea), kinds(Kind::Adr), kinds(Kind::Spec), kinds(Kind::Sprint), INDEX_FILE);
                }
            });
            Ok(true)
        }
        Cmd::Arch { check } => {
            if let Some(id) = check {
                let index = Index::build(&root)?;
                let adr = index.by_id(id).with_context(|| format!("Cannot find {id}"))?;
                anyhow::ensure!(adr.kind == Some(Kind::Adr), "{id} is not an ADR");
                let violations = architecture::check_adr(&root, adr)?.with_context(|| format!("{id} has no architecture rules"))?;
                out(j, json!({"violations": violations}), || {
                    for item in &violations {
                        println!("{} {}: {} → {}", item.conflict.adr, item.conflict.rule, item.edge.from, item.edge.to);
                    }
                });
                Ok(violations.is_empty())
            } else {
                let model = architecture::analyze(&root)?.context("Expected a layered NestJS application under src/<feature>/<layer>/")?;
                let mermaid = architecture::export_model(&root, &model)?;
                out(j, json!({"model": model, "mermaid": mermaid}), || print!("{mermaid}"));
                Ok(true)
            }
        }
        Cmd::Search { query, limit } => {
            let q = query.join(" ");
            if q.trim().is_empty() {
                bail!("tell me what to search for: `conclave search \"text\"`");
            }
            let idx = Index::load_or_build(&root)?;
            let hits = idx.search(&q, *limit);
            out(j, json!({"ok": true, "query": q, "hits": hits}), || {
                if hits.is_empty() {
                    println!("No results for \"{q}\".");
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
        Cmd::Check { id, all } => check(&root, j, id.as_deref(), *all),
        Cmd::Context { paths } => context(&root, j, paths),
        Cmd::Status { brief } => status(&root, j, *brief),
        Cmd::Export { id, to, dry_run, force, phase } => export_cmd(&root, j, id, to.as_deref(), *dry_run, *force, *phase),
        Cmd::Import { from, dry_run, force } => import_cmd(&root, j, from, *dry_run, *force),
        Cmd::Learn => learn(),
        Cmd::Tui => {
            if j || !interactive() {
                bail!("`conclave tui` needs an interactive terminal. Open another pane (tmux, the IDE terminal) and run `conclave tui` there.");
            }
            tui::run(&root)
        }
    }
}

fn interactive() -> bool {
    console::user_attended() && console::Term::stdout().is_term() && console::Term::stderr().is_term()
}

fn init(root: &Path, j: bool, yes: bool, force: bool, lang: Option<String>, team_mode: Option<String>) -> Result<bool> {
    if root.join(config::CONFIG_FILE).exists() && !force {
        bail!("this repo already has {} — use `conclave init --force` to redo it", config::CONFIG_FILE);
    }
    let det = detect::run(root);
    let mut cfg = Config::defaults(&det.framework, det.stack.clone());
    if let Some(l) = lang {
        cfg.lang = l;
    }
    if let Some(t) = team_mode {
        if t != "solo" && t != "team" {
            bail!("--team-mode must be solo or team");
        }
        cfg.team_mode = t;
    }
    let wizard = !yes && !j && interactive();
    if wizard {
        init_wizard(root, &det, &mut cfg)?;
    }
    let (gi, idx) = cfg.install(root)?;
    out(j, json!({"ok": true, "config": cfg, "detected": det, "gitignore_updated": gi, "indexed_files": idx.docs.len()}), || {
        if !wizard {
            println!("{} config written to {} (framework: {}, stack: {})", style("✔").green(), config::CONFIG_FILE, cfg.framework, if cfg.stack.is_empty() { "-".into() } else { cfg.stack.join(", ") });
            println!("{} {} markdown files in the local memory", style("✔").green(), idx.docs.len());
        }
    });
    if wizard {
        cliclack::outro(format!("{} markdown files in memory. Continue with {} or {}", idx.docs.len(), style("conclave learn").cyan(), style("/conclave:adr").cyan()))?;
    }
    Ok(true)
}

fn init_wizard(root: &Path, det: &detect::Detection, cfg: &mut Config) -> Result<()> {
    cliclack::intro(style(" conclave init ").on_cyan().black())?;
    let found = format!(
        "Repo: {}\nStack: {}\nFramework SDD: {}\nHarness: {}",
        root.display(),
        if det.stack.is_empty() { "not detected".into() } else { det.stack.join(", ") },
        det.framework,
        if det.harness.is_empty() { "none (no CLAUDE.md)".into() } else { det.harness.join(", ") }
    );
    cliclack::note("What I found", found)?;
    if det.framework == "multiple" {
        cliclack::log::warning("There is more than one SDD framework (openspec/, .specify/, .planning/). Pick one below.")?;
    }
    cfg.framework = cliclack::select("The repo's SDD framework")
        .initial_value(if det.framework == "multiple" { "none".to_string() } else { cfg.framework.clone() })
        .item("none".to_string(), "None", "docs/adr, docs/specs")
        .item("openspec".to_string(), "OpenSpec", "openspec/")
        .item("spec-kit".to_string(), "GitHub Spec Kit", ".specify/")
        .item("gsd".to_string(), "GSD", ".planning/")
        .interact()?;
    cfg.lang = cliclack::select("Prose language (headings stay in English so SDD tools can parse them)")
        .initial_value(cfg.lang.clone())
        .item("en".to_string(), "English", "default")
        .item("es".to_string(), "Español", "Spanish")
        .interact()?;
    cfg.team_mode = cliclack::select("Who uses conclave in this repo?")
        .initial_value(cfg.team_mode.clone())
        .item("solo".to_string(), "Just me", "")
        .item("team".to_string(), "A team", "deciders and approval via PR")
        .interact()?;
    cfg.adr_dir = cliclack::input("ADR folder").default_input(&cfg.adr_dir).interact()?;
    cfg.spec_dir = cliclack::input("Spec folder").default_input(&cfg.spec_dir).interact()?;
    cfg.sprint_dir = cliclack::input("Sprint folder").default_input(&cfg.sprint_dir).interact()?;
    cfg.sources = cliclack::multiselect("Sources the agent may use for research")
        .initial_values(cfg.sources.clone())
        .item("docs".to_string(), "Versioned official docs", "Context7")
        .item("web".to_string(), "Web search", "")
        .item("repo".to_string(), "The repo", "code, lockfiles, git log")
        .item("github".to_string(), "GitHub issues and PRs", "")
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
        bail!("missing title: `conclave new {} \"title\"`", kind.as_str());
    }
    if kind == Kind::Spec && spec_type != "feature" && spec_type != "bug" {
        bail!("--type must be feature or bug");
    }
    let cfg = Config::load(root)?;
    let (id, num) = next_id(root, &cfg, kind);
    let slug = templates::slugify(title);
    let rel = format!("{}/{}-{}.md", cfg.dir_for(kind).trim_end_matches('/'), id, slug);
    let path = root.join(&rel);
    if path.exists() {
        bail!("{rel} already exists");
    }
    std::fs::create_dir_all(path.parent().unwrap())?;
    let body = templates::render(kind, &cfg.lang, &templates::Vars { id: &id, num: &num, title, date: &doc::today(), spec_type });
    std::fs::write(&path, body)?;
    out(j, json!({"ok": true, "id": id, "path": rel}), || {
        println!("{} {} created at {}", style("✔").green(), style(&id).bold(), style(&rel).cyan());
        println!("  Fill in every {} and empty {} before accepting. `conclave lint {}` tells you what is missing.", style("[?]").yellow(), style("## Open questions").bold(), rel);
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
            let raw = std::fs::read_to_string(p).with_context(|| format!("cannot read {p}"))?;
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
            println!("No ADRs, specs or sprints yet. Create one with `conclave new adr \"title\"`.");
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
            println!("\n{} docs, {} with errors, {} grey zones{}", reports.len(), reports.iter().filter(|r| !r.errors.is_empty()).count(), grey, if strict { " (strict)" } else { "" });
        }
    });
    Ok(ok)
}

fn find_by_id<'a>(idx: &'a Index, id: &str) -> Result<&'a doc::Doc> {
    idx.by_id(id).with_context(|| format!("cannot find {id} in the memory (did you run `conclave scan`?)"))
}

fn accept(root: &Path, j: bool, id: &str) -> Result<bool> {
    let idx = Index::build(root)?;
    idx.save(root)?;
    let d = find_by_id(&idx, id)?;
    let kind = d.kind.context("the document has no `kind`")?;
    let (from, to) = workflow::transition(kind);
    if d.status.as_deref() != Some(from) {
        bail!("{id} is `{}`; it can only move from `{from}` to `{to}`", d.status.as_deref().unwrap_or("?"));
    }
    let report = lint::check(d);
    if !report.errors.is_empty() || !report.blockers.is_empty() {
        out(j, json!({"ok": false, "id": id, "reason": "grey_zones", "report": report}), || {
            println!("{} {id} cannot move to `{to}` yet:", style("✖").red());
            for e in report.errors.iter().chain(report.blockers.iter()) {
                println!("    - {e}");
            }
        });
        return Ok(false);
    }
    if j || !interactive() {
        bail!("`conclave accept` is run by a person in an interactive terminal. The agent leaves docs in `{from}`; ask the human to run `conclave accept {id}`.");
    }
    let ok = cliclack::confirm(format!("Move {id} to `{to}`? {}", if kind == Kind::Adr { "It becomes version 1.0.0 and immutable; to change the decision, write a new ADR." } else { "" }))
        .initial_value(false)
        .interact()?;
    if !ok {
        println!("No changes.");
        return Ok(true);
    }
    workflow::promote(root, d)?;
    println!("{} {id} → {to}", style("✔").green());
    Ok(true)
}

fn check(root: &Path, j: bool, id: Option<&str>, all: bool) -> Result<bool> {
    let idx = Index::build(root)?;
    idx.save(root)?;
    let adrs = match id {
        Some(id) => vec![find_by_id(&idx, id)?],
        None => verify::selected(idx.of_kind(Kind::Adr), all),
    };
    let mut results = Vec::new();
    for d in adrs {
        results.extend(verify::run(root, d)?);
    }
    let ok = results.iter().all(|r| r.ok);
    out(j, json!({"ok": ok, "results": results}), || print_check(&results, id, all));
    Ok(ok)
}

fn print_check(results: &[verify::Outcome], id: Option<&str>, all: bool) {
    if results.is_empty() {
        match id {
            Some(id) => println!("{id} has no Verify commands."),
            None => println!("No {} ADRs with Verify commands.", if all { "accepted or proposed" } else { "accepted" }),
        }
    }
    for r in results {
        let mark = if r.ok { style("✔").green() } else { style("✖").red() };
        println!("{mark} {} {}", style(r.id.as_deref().unwrap_or("?")).bold(), r.command);
        if !r.ok {
            for l in r.stdout.lines().chain(r.stderr.lines()) {
                println!("    {}", style(l).dim());
            }
        }
    }
}

fn context(root: &Path, j: bool, paths: &[String]) -> Result<bool> {
    if paths.is_empty() {
        bail!("pass one or more files: `conclave context src/x.ts`");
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
            println!("No ADR governs those files.");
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
    for kind in Kind::ALL {
        for d in idx.of_kind(kind) {
            let r = lint::check(d);
            rows.push(json!({"kind": kind.as_str(), "id": d.id, "title": d.title, "status": d.status, "path": d.path, "errors": r.errors.len(), "grey_zones": r.blockers.len()}));
        }
    }
    if brief && !j {
        let n = |k: &str| rows.iter().filter(|r| r["kind"] == k).count();
        let grey: u64 = rows.iter().map(|r| r["grey_zones"].as_u64().unwrap_or(0)).sum();
        println!("conclave: {} idea, {} ADR, {} spec, {} sprint in this repo, {grey} grey zones. Before editing files, `conclave --json context <files>` tells which ADRs apply.", n("idea"), n("adr"), n("spec"), n("sprint"));
        return Ok(true);
    }
    out(j, json!({"ok": true, "docs": rows}), || {
        if rows.is_empty() {
            println!("No documents yet. Try `conclave new adr \"title\"` or `conclave learn`.");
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

/// The framework to export to: `--to`, else the configured one, else the detected one.
fn export_framework(root: &Path, to: Option<&str>, phase: Option<u32>) -> Result<String> {
    let framework = match to {
        Some(f) => f.to_string(),
        None => Config::load(root).map(|c| c.framework).unwrap_or_else(|_| detect::framework(root)),
    };
    if !export::FRAMEWORKS.contains(&framework.as_str()) {
        bail!("framework `{framework}`: I do not know what to export to. Use --to {}", export::FRAMEWORKS.join("|"));
    }
    if phase.is_some() && framework != "gsd" {
        bail!("--phase only applies to GSD");
    }
    Ok(framework)
}

/// R-0002-1: nothing with grey zones leaves conclave. Returns the lint errors of the spec and its ADRs, and the ADRs.
fn export_sources(idx: &Index, d: &doc::Doc) -> Result<(Vec<String>, Vec<export::Adr>)> {
    let mut errors = Vec::new();
    let mut adrs = Vec::new();
    let mut sources = vec![d];
    for a in d.fm("adrs").unwrap_or("").split(',').map(str::trim).filter(|a| !a.is_empty()) {
        let ad = find_by_id(idx, a)?;
        if matches!(ad.status.as_deref(), Some("superseded") | Some("rejected")) {
            errors.push(format!("{a} is `{}`: remove it from `adrs:` or point to the one that replaces it", ad.status.as_deref().unwrap_or("")));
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
    Ok((errors, adrs))
}

fn import_cmd(root: &Path, j: bool, from: &str, dry_run: bool, force: bool) -> Result<bool> {
    if from != "scrum" {
        bail!("unknown source `{from}`: the only one is `scrum`");
    }
    let cfg = Config::load(root)?;
    let planned = import::plan(root, &cfg)?;
    let written = if dry_run { 0 } else { import::write(root, &planned, force)? };
    if !dry_run {
        Index::build(root)?.save(root)?;
    }
    out(j, json!({"ok": true, "from": from, "dry_run": dry_run, "written": written, "files": planned}), || {
        for c in &planned {
            let note = if c.exists && !force { " (imported before, skipped; --force writes it again)" } else { "" };
            println!("  {} → {}{note}", c.from, style(&c.to).cyan());
        }
        let verb = if dry_run { "would be written (--dry-run)".to_string() } else { format!("written: {written}") };
        println!("{} {} document(s) {verb}", style("✔").green(), planned.len());
        if !dry_run {
            println!("  Next: `conclave lint` lists the grey zones the import left for you to answer.");
        }
    });
    Ok(true)
}

fn export_cmd(root: &Path, j: bool, id: &str, to: Option<&str>, dry_run: bool, force: bool, phase: Option<u32>) -> Result<bool> {
    let framework = export_framework(root, to, phase)?;
    let idx = Index::build(root)?;
    idx.save(root)?;
    let d = find_by_id(&idx, id)?;
    if d.kind != Some(Kind::Spec) {
        bail!("{id} is not a spec: you export a spec and the ADRs in its `adrs:` travel with it");
    }
    let (mut errors, adrs) = export_sources(&idx, d)?;
    let spec = export::spec_from(d);
    let capability = d.fm("capability").map(str::to_string).unwrap_or_else(|| templates::slugify(&spec.title));
    let mut plan = export::plan(root, &framework, &spec, &adrs, &capability, phase);
    if framework == "openspec" && d.fm("capability").is_none() {
        plan.warnings.push(format!("no `capability:` in the frontmatter, using `{capability}`; OpenSpec recommends naming the capability, not the change"));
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
            println!("{} {id} cannot be exported to {framework}:", style("✖").red());
            for e in &errors {
                println!("    - {e}");
            }
        } else {
            let verb = if written { "written" } else { "valid, nothing written (--dry-run)" };
            println!("{} {id} → {framework} ({verb})", style("✔").green());
            for p in &paths {
                println!("    {}", style(p).cyan());
            }
        }
        for w in &plan.warnings {
            println!("    {} {w}", style("warning").yellow());
        }
    });
    Ok(ok)
}

fn learn() -> Result<bool> {
    let steps: &[(&str, &str)] = &[
        ("1 · What an ADR is", "An ADR records ONE architecture decision: what we decided, why, and which rules follow from it.\nIt is not a plan or a design. It is short (under 80 lines) and once accepted it is not edited: if the decision changes, you write another ADR that supersedes it."),
        ("2 · Rules and Verify", "Rules use MUST / MUST NOT / SHOULD and have an ID (R-0001-1).\nEvery rule must be checkable. `## Verify` holds a command that exits 0 when the rule holds, for example:\n  ! grep -rn \"offset\" src/api\n`conclave check` runs those commands for every accepted ADR."),
        ("3 · applies_to", "In the frontmatter, `applies_to` lists the files the ADR governs (globs).\nThat way the agent only loads the ADRs that matter: `conclave context src/api/orders.ts` shows which ones apply."),
        ("4 · What a spec is", "A spec describes ONE change: a feature or a bug.\nIt has the business why, the scope and what is out of it, business rules, requirements with GIVEN/WHEN/THEN scenarios and tasks that end in a verification command.\nHeadings are in English so OpenSpec and Spec Kit can understand them."),
        ("5 · Grey zones", "Everything the agent assumes is marked with [?]. Everything unknown goes in `## Open questions`.\n`conclave lint` lists them. While any remain, the ADR cannot be accepted and the spec cannot move to ready."),
        ("6 · Who decides", "The agent proposes; you decide. Only a person in a terminal can run `conclave accept ADR-0001`.\nIn Claude Code use /conclave:adr, /conclave:spec and /conclave:sprint to draft in short rounds."),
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
        if i + 1 < steps.len() && !cliclack::confirm("Continue?").initial_value(true).interact()? {
            cliclack::outro("Pick it up again any time with `conclave learn`.")?;
            return Ok(true);
        }
    }
    cliclack::outro(format!("Done. Try {}", style("conclave new adr \"my first decision\"").cyan()))?;
    Ok(true)
}
