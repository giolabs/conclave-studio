use super::*;
use ratatui::{Terminal, backend::TestBackend};

const ADR: &str = "---\nkind: adr\nid: ADR-0001\nstatus: proposed\nversion: 0.1.0\napplies_to: [\"src/**\"]\n---\n# ADR-0001: Event queue\n\n## Context\n- Fact.\n## Decision\nWe use SQS FIFO.\n## Rules\n- R-0001-1 MUST publish through src/events.\n## Verify\n```bash\ntrue\n```\n## Alternatives\n- Nothing: rejected.\n## Consequences\n- Bad: cost.\n## Out of scope\n- Retries.\n## Open questions\n- [ ] FIFO or standard?\n  - a) FIFO ★\n  - b) Standard\n";

struct Repo(PathBuf);
impl Drop for Repo {
    fn drop(&mut self) {
        // A second panic while unwinding would abort the test run and hide the original failure.
        if let Err(e) = remove_tree(&self.0)
            && !std::thread::panicking()
        {
            panic!("could not clean up {}: {e}", self.0.display());
        }
    }
}

/// Removes a test directory; a directory that is already gone counts as removed.
fn remove_tree(dir: &std::path::Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

fn repo(name: &str, with_config: bool) -> Repo {
    let root = std::env::temp_dir().join(format!("conclave-tui-{name}-{}", std::process::id()));
    remove_tree(&root).unwrap();
    std::fs::create_dir_all(root.join("docs/adr")).unwrap();
    std::fs::create_dir_all(root.join(".git")).unwrap();
    std::fs::write(root.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    std::fs::write(root.join("docs/adr/ADR-0001-queue.md"), ADR).unwrap();
    if with_config {
        Config::defaults("none", vec![]).save(&root).unwrap();
    }
    Repo(root)
}

fn key(c: KeyCode) -> KeyEvent {
    KeyEvent::new(c, KeyModifiers::NONE)
}

fn screen(app: &App) -> String {
    let mut t = Terminal::new(TestBackend::new(120, 32)).unwrap();
    t.draw(|f| view::draw(app, f)).unwrap();
    let buf = t.backend().buffer();
    (0..buf.area.height).map(|y| (0..buf.area.width).map(|x| buf[(x, y)].symbol()).collect::<String>()).collect::<Vec<_>>().join("\n")
}

#[test]
fn board_shows_docs_and_grey_zones() {
    let r = repo("board", true);
    let app = App::new(&r.0).unwrap();
    let s = screen(&app);
    assert!(s.contains("ADR-0001") && s.contains("proposed") && s.contains("● 1"), "{s}");
    assert!(s.contains("We use SQS FIFO.") && s.contains("main"), "{s}");
    assert!(r.0.join(config::INDEX_FILE).exists(), "reload must refresh the memory index");
}

#[test]
fn resolving_a_question_edits_the_markdown_and_unblocks_accept() {
    let r = repo("resolve", true);
    let mut app = App::new(&r.0).unwrap();
    app.on_key(key(KeyCode::Char('a')));
    assert!(app.modal.is_none() && app.msg.as_ref().is_some_and(|m| m.1), "accept must be refused with grey zones");

    app.on_key(key(KeyCode::Enter)); // board → grey zones of the selected doc
    assert_eq!(app.tab, Tab::Grey);
    assert!(screen(&app).contains("★ recommended"));
    app.on_key(key(KeyCode::Enter)); // open the picker, cursor on the recommended option
    assert!(matches!(app.modal, Some(Modal::Choose { cursor: 0 })));
    app.on_key(key(KeyCode::Down));
    app.on_key(key(KeyCode::Enter));
    let raw = std::fs::read_to_string(r.0.join("docs/adr/ADR-0001-queue.md")).unwrap();
    assert!(raw.ends_with("- [x] FIFO or standard? → b) Standard\n"), "{raw}");
    assert!(app.grey.is_empty());

    app.on_key(key(KeyCode::Char('1')));
    app.on_key(key(KeyCode::Char('a')));
    assert!(matches!(app.modal, Some(Modal::Confirm { .. })), "{:?}", app.msg);
    app.on_key(key(KeyCode::Char('s'))); // 's' (sí) still confirms, alongside 'y'
    let raw = std::fs::read_to_string(r.0.join("docs/adr/ADR-0001-queue.md")).unwrap();
    assert!(raw.contains("status: accepted") && raw.contains("version: 1.0.0"), "{raw}");
}

#[test]
fn assumptions_are_confirmed_after_asking() {
    let r = repo("assume", true);
    let p = r.0.join("docs/adr/ADR-0001-queue.md");
    std::fs::write(&p, ADR.replace("We use SQS FIFO.", "We use SQS FIFO [?] up to 3000 msg/s.")).unwrap();
    let mut app = App::new(&r.0).unwrap();
    app.tab = Tab::Grey;
    let i = app.grey.iter().position(|g| matches!(g.kind, GreyKind::Assumption(_))).unwrap();
    app.sel_grey = i;
    app.on_key(key(KeyCode::Enter));
    app.on_key(key(KeyCode::Char('n')));
    assert!(std::fs::read_to_string(&p).unwrap().contains("[?]"), "n must not touch the file");
    app.on_key(key(KeyCode::Enter));
    app.on_key(key(KeyCode::Char('y')));
    assert!(std::fs::read_to_string(&p).unwrap().contains("We use SQS FIFO up to 3000 msg/s."));
}

#[test]
fn reloads_when_files_change_on_disk() {
    let r = repo("watch", true);
    let mut app = App::new(&r.0).unwrap();
    assert!(!app.refresh_if_changed().unwrap());
    std::fs::write(r.0.join("docs/adr/ADR-0001-queue.md"), ADR.replace("- [ ] FIFO", "- [x] FIFO")).unwrap();
    assert!(app.refresh_if_changed().unwrap());
    assert!(app.grey.is_empty());
    std::fs::write(r.0.join("docs/adr/ADR-0002-otro.md"), ADR.replace("ADR-0001", "ADR-0002")).unwrap();
    assert!(app.refresh_if_changed().unwrap());
    assert_eq!(app.rows.len(), 2);
}

#[test]
fn wizard_runs_first_and_writes_config() {
    let r = repo("wizard", false);
    let mut app = App::new(&r.0).unwrap();
    assert!(app.wizard.is_some());
    assert!(screen(&app).contains("step 1 of 7"));
    app.on_key(key(KeyCode::Enter)); // framework
    app.on_key(key(KeyCode::Down)); // lang → es (Spanish prose stays supported)
    app.on_key(key(KeyCode::Enter));
    app.on_key(key(KeyCode::Enter)); // team
    for _ in 0..3 {
        app.on_key(key(KeyCode::Backspace)); // docs/adr → docs/
    }
    for c in "decisions".chars() {
        app.on_key(key(KeyCode::Char(c)));
    }
    for _ in 0..3 {
        app.on_key(key(KeyCode::Enter)); // adr, spec, sprint dirs
    }
    app.on_key(key(KeyCode::Char(' '))); // untick "docs"
    app.on_key(key(KeyCode::Enter));
    assert!(app.wizard.is_none(), "{:?}", app.msg);
    let cfg = Config::load(&r.0).unwrap();
    assert_eq!((cfg.lang.as_str(), cfg.adr_dir.as_str()), ("es", "docs/decisions"));
    assert!(!cfg.sources.contains(&"docs".to_string()));
    assert!(std::fs::read_to_string(r.0.join(".gitignore")).unwrap().contains(config::INDEX_FILE));
    assert!(screen(&app).contains("Dashboard"));
}

#[test]
fn wizard_esc_on_first_step_quits_without_writing() {
    let r = repo("wizard-esc", false);
    let mut app = App::new(&r.0).unwrap();
    assert!(matches!(app.on_key(key(KeyCode::Esc)), Action::Quit));
    assert!(!r.0.join(config::CONFIG_FILE).exists());
}
