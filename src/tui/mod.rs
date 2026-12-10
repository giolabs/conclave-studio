//! `conclave tui`: a live dashboard for a side terminal pane (tmux, IDE terminal, ADEs)
//! next to Claude Code, which cannot host a TUI itself (ADR-0001).
//! The markdown files are the source of truth: every action edits them, and the
//! screen reloads whenever they change on disk, whoever changed them.

mod grey;
mod view;
mod wizard;

use crate::config::{self, Config};
use crate::doc::{Doc, Kind};
use crate::index::{self, Index};
use crate::{lint, workflow};
use anyhow::Result;
use ratatui::crossterm::event::{self, Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

const POLL: Duration = Duration::from_millis(250);
const REFRESH: Duration = Duration::from_secs(1);

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tab {
    Board,
    Grey,
}

pub struct DocRow {
    pub doc: Doc,
    pub raw: String,
    pub report: lint::Report,
}

pub enum GreyKind {
    Question(grey::Question),
    Assumption(String),
    /// Any other lint blocker (e.g. empty `applies_to`): fixed by editing.
    Other(String),
}

pub struct GreyItem {
    /// Index into `App::rows`.
    pub row: usize,
    pub line: usize,
    pub kind: GreyKind,
}

pub enum Modal {
    /// y/n before an action that edits a file.
    Confirm { text: String, then: Pending },
    /// Picking one of the options of the selected question.
    Choose { cursor: usize },
}

pub enum Pending {
    Accept(usize),
    ConfirmAssumption(usize),
}

pub enum Action {
    None,
    Quit,
    Edit(PathBuf, usize),
}

pub struct App {
    pub root: PathBuf,
    pub wizard: Option<wizard::Wizard>,
    pub cfg: Option<Config>,
    pub tab: Tab,
    pub rows: Vec<DocRow>,
    pub grey: Vec<GreyItem>,
    pub sel_doc: usize,
    pub sel_grey: usize,
    pub modal: Option<Modal>,
    /// Last message for the status line; `true` = error.
    pub msg: Option<(String, bool)>,
    pub branch: Option<String>,
    fingerprint: Vec<(PathBuf, Option<SystemTime>, u64)>,
}

fn fingerprint(root: &Path) -> Vec<(PathBuf, Option<SystemTime>, u64)> {
    let mut files = index::markdown_files(root);
    files.push(root.join(config::CONFIG_FILE));
    files
        .into_iter()
        .map(|p| {
            let m = std::fs::metadata(&p).ok();
            let t = m.as_ref().and_then(|m| m.modified().ok());
            let len = m.map(|m| m.len()).unwrap_or(0);
            (p, t, len)
        })
        .collect()
}

fn branch(root: &Path) -> Option<String> {
    let head = std::fs::read_to_string(root.join(".git/HEAD")).ok()?;
    head.trim().strip_prefix("ref: refs/heads/").map(str::to_string)
}

fn clock() -> String {
    let secs = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    // Local time needs a tz database; UTC keeps the binary dependency-free and is only a "something changed" hint.
    format!("{:02}:{:02}:{:02} UTC", secs / 3600 % 24, secs / 60 % 60, secs % 60)
}

impl App {
    pub fn new(root: &Path) -> Result<App> {
        let mut app = App {
            root: root.to_path_buf(),
            wizard: None,
            cfg: None,
            tab: Tab::Board,
            rows: vec![],
            grey: vec![],
            sel_doc: 0,
            sel_grey: 0,
            modal: None,
            msg: None,
            branch: branch(root),
            fingerprint: vec![],
        };
        if !root.join(config::CONFIG_FILE).exists() {
            app.wizard = Some(wizard::Wizard::new(root));
        }
        app.reload()?;
        Ok(app)
    }

    /// Re-read every markdown file and rebuild the memory index.
    pub fn reload(&mut self) -> Result<()> {
        self.fingerprint = fingerprint(&self.root);
        self.cfg = Config::load(&self.root).ok();
        let idx = Index::build(&self.root)?;
        if self.cfg.is_some() {
            idx.save(&self.root)?;
        }
        let mut rows = Vec::new();
        for kind in [Kind::Adr, Kind::Spec, Kind::Sprint] {
            for d in idx.of_kind(kind) {
                let raw = std::fs::read_to_string(self.root.join(&d.path)).unwrap_or_default();
                rows.push(DocRow { report: lint::check(d), doc: d.clone(), raw });
            }
        }
        let mut items = Vec::new();
        for (i, r) in rows.iter().enumerate() {
            for q in grey::questions(&r.raw) {
                items.push(GreyItem { row: i, line: q.line, kind: GreyKind::Question(q) });
            }
            for a in &r.doc.assumptions {
                let (line, text) = match a.strip_prefix('L').and_then(|x| x.split_once(": ")) {
                    Some((n, t)) => (n.parse().unwrap_or(0), t.to_string()),
                    None => {
                        let key = a.split(':').next().unwrap_or("");
                        (grey::frontmatter_line(&r.raw, key).unwrap_or(0), a.clone())
                    }
                };
                items.push(GreyItem { row: i, line, kind: GreyKind::Assumption(text) });
            }
        }
        for (i, r) in rows.iter().enumerate() {
            for b in r.report.blockers.iter().filter(|b| !b.starts_with("pregunta abierta") && !b.starts_with("supuesto sin resolver")) {
                let key = b.trim_start_matches('`').split('`').next().unwrap_or("");
                items.push(GreyItem { row: i, line: grey::frontmatter_line(&r.raw, key).unwrap_or(1), kind: GreyKind::Other(b.clone()) });
            }
        }
        items.sort_by_key(|g| (g.row, g.line));
        // keep the selection on the same document when files move around
        let sel_path = self.rows.get(self.sel_doc).map(|r| r.doc.path.clone());
        self.rows = rows;
        self.grey = items;
        self.sel_doc = sel_path.and_then(|p| self.rows.iter().position(|r| r.doc.path == p)).unwrap_or(self.sel_doc).min(self.rows.len().saturating_sub(1));
        self.sel_grey = self.sel_grey.min(self.grey.len().saturating_sub(1));
        Ok(())
    }

    /// Reload if any markdown file (or the config) changed on disk. Returns true if it did.
    pub fn refresh_if_changed(&mut self) -> Result<bool> {
        if fingerprint(&self.root) == self.fingerprint {
            return Ok(false);
        }
        self.reload()?;
        self.msg = Some((format!("actualizado {}", clock()), false));
        Ok(true)
    }

    pub fn grey_count(&self, row: usize) -> usize {
        self.rows[row].report.blockers.len()
    }

    fn write(&mut self, row: usize, new: String, ok: String) -> Result<()> {
        std::fs::write(self.root.join(&self.rows[row].doc.path), new)?;
        self.reload()?;
        self.msg = Some((ok, false));
        Ok(())
    }

    fn selected_question(&self) -> Option<&grey::Question> {
        match &self.grey.get(self.sel_grey)?.kind {
            GreyKind::Question(q) => Some(q),
            _ => None,
        }
    }

    pub fn on_key(&mut self, key: KeyEvent) -> Action {
        if key.kind != KeyEventKind::Press {
            return Action::None;
        }
        if key.modifiers.contains(KeyModifiers::CONTROL) && key.code == KeyCode::Char('c') {
            return Action::Quit;
        }
        match self.handle(key) {
            Ok(a) => a,
            Err(e) => {
                self.msg = Some((format!("{e:#}"), true));
                Action::None
            }
        }
    }

    fn handle(&mut self, key: KeyEvent) -> Result<Action> {
        if let Some(w) = self.wizard.as_mut() {
            return match w.on_key(key) {
                wizard::Step::Continue => Ok(Action::None),
                wizard::Step::Cancel => Ok(Action::Quit),
                wizard::Step::Done(cfg) => {
                    cfg.save(&self.root)?;
                    crate::ensure_gitignore(&self.root)?;
                    self.wizard = None;
                    self.reload()?;
                    self.msg = Some((format!("config escrito en {}. Creá un ADR con /conclave-sdd:adr en Claude Code.", config::CONFIG_FILE), false));
                    Ok(Action::None)
                }
            };
        }
        if let Some(modal) = self.modal.take() {
            return self.handle_modal(modal, key);
        }
        match key.code {
            KeyCode::Char('q') | KeyCode::Esc => return Ok(Action::Quit),
            KeyCode::Char('1') => self.tab = Tab::Board,
            KeyCode::Char('2') => self.tab = Tab::Grey,
            KeyCode::Tab | KeyCode::BackTab => self.tab = if self.tab == Tab::Board { Tab::Grey } else { Tab::Board },
            KeyCode::Char('r') => {
                self.reload()?;
                self.msg = Some((format!("releído {}", clock()), false));
            }
            KeyCode::Down | KeyCode::Char('j') => self.step(1),
            KeyCode::Up | KeyCode::Char('k') => self.step(-1),
            KeyCode::Char('e') => return Ok(self.edit_target().map(|(p, l)| Action::Edit(p, l)).unwrap_or(Action::None)),
            KeyCode::Char('a') if self.tab == Tab::Board => self.ask_accept()?,
            KeyCode::Enter if self.tab == Tab::Board && !self.rows.is_empty() => {
                if let Some(i) = self.grey.iter().position(|g| g.row == self.sel_doc) {
                    self.sel_grey = i;
                    self.tab = Tab::Grey;
                } else {
                    self.msg = Some(("este documento no tiene zonas grises".into(), false));
                }
            }
            KeyCode::Enter if self.tab == Tab::Grey => self.ask_resolve(),
            KeyCode::Char(c) if self.tab == Tab::Grey && self.selected_question().is_some_and(|q| q.options.iter().any(|o| o.key == c)) => {
                self.resolve_question(c)?;
            }
            _ => {}
        }
        Ok(Action::None)
    }

    fn step(&mut self, d: isize) {
        let (sel, len) = match self.tab {
            Tab::Board => (&mut self.sel_doc, self.rows.len()),
            Tab::Grey => (&mut self.sel_grey, self.grey.len()),
        };
        if len > 0 {
            *sel = (*sel as isize + d).clamp(0, len as isize - 1) as usize;
        }
    }

    fn edit_target(&self) -> Option<(PathBuf, usize)> {
        match self.tab {
            Tab::Board => self.rows.get(self.sel_doc).map(|r| (self.root.join(&r.doc.path), 1)),
            Tab::Grey => self.grey.get(self.sel_grey).map(|g| (self.root.join(&self.rows[g.row].doc.path), g.line.max(1))),
        }
    }

    fn ask_accept(&mut self) -> Result<()> {
        let Some(r) = self.rows.get(self.sel_doc) else { return Ok(()) };
        let (id, kind) = (r.doc.id.clone().unwrap_or_default(), r.doc.kind.unwrap_or(Kind::Adr));
        let (from, to) = workflow::transition(kind);
        if r.doc.status.as_deref() != Some(from) {
            anyhow::bail!("{id} está en `{}`; solo se pasa de `{from}` a `{to}`", r.doc.status.as_deref().unwrap_or("?"));
        }
        if !r.report.errors.is_empty() || !r.report.blockers.is_empty() {
            anyhow::bail!("{id} tiene {} error(es) y {} zona(s) gris(es): resolvelas antes (tecla 2)", r.report.errors.len(), r.report.blockers.len());
        }
        let extra = if kind == Kind::Adr { " Queda en 1.0.0 e inmutable." } else { "" };
        self.modal = Some(Modal::Confirm { text: format!("¿Pasar {id} a `{to}`?{extra}"), then: Pending::Accept(self.sel_doc) });
        Ok(())
    }

    fn ask_resolve(&mut self) {
        let Some(g) = self.grey.get(self.sel_grey) else { return };
        match &g.kind {
            GreyKind::Question(q) if q.options.is_empty() => {
                self.msg = Some(("esta pregunta no tiene opciones: pedíselas a Claude o abrila con `e`".into(), false));
            }
            GreyKind::Question(q) => {
                let cursor = q.options.iter().position(|o| o.recommended).unwrap_or(0);
                self.modal = Some(Modal::Choose { cursor });
            }
            GreyKind::Other(_) => self.msg = Some(("esto se corrige editando el documento: tecla e".into(), false)),
            GreyKind::Assumption(text) => {
                let id = self.rows[g.row].doc.id.clone().unwrap_or_default();
                self.modal = Some(Modal::Confirm { text: format!("¿Confirmar el supuesto de {id} L{} tal como está y quitarle el [?]?\n{text}", g.line), then: Pending::ConfirmAssumption(self.sel_grey) });
            }
        }
    }

    fn resolve_question(&mut self, key: char) -> Result<()> {
        let g = &self.grey[self.sel_grey];
        let (row, line) = (g.row, g.line);
        let new = grey::choose(&self.rows[row].raw, line, key)?;
        let id = self.rows[row].doc.id.clone().unwrap_or_default();
        self.write(row, new, format!("{id} L{line}: elegida {key})"))
    }

    fn handle_modal(&mut self, modal: Modal, key: KeyEvent) -> Result<Action> {
        match modal {
            Modal::Confirm { text, then } => match key.code {
                KeyCode::Char('s') | KeyCode::Char('y') => match then {
                    Pending::Accept(i) => {
                        let to = workflow::promote(&self.root, &self.rows[i].doc)?;
                        let id = self.rows[i].doc.id.clone().unwrap_or_default();
                        self.reload()?;
                        self.msg = Some((format!("{id} → {to}"), false));
                    }
                    Pending::ConfirmAssumption(i) => {
                        let (row, line) = (self.grey[i].row, self.grey[i].line);
                        let new = grey::confirm_assumption(&self.rows[row].raw, line)?;
                        let id = self.rows[row].doc.id.clone().unwrap_or_default();
                        self.write(row, new, format!("{id} L{line}: supuesto confirmado"))?;
                    }
                },
                KeyCode::Char('n') | KeyCode::Esc => self.msg = Some(("sin cambios".into(), false)),
                _ => self.modal = Some(Modal::Confirm { text, then }),
            },
            Modal::Choose { cursor } => {
                let n = self.selected_question().map(|q| q.options.len()).unwrap_or(0);
                match key.code {
                    KeyCode::Esc => {}
                    KeyCode::Down | KeyCode::Char('j') => self.modal = Some(Modal::Choose { cursor: (cursor + 1).min(n.saturating_sub(1)) }),
                    KeyCode::Up | KeyCode::Char('k') => self.modal = Some(Modal::Choose { cursor: cursor.saturating_sub(1) }),
                    KeyCode::Enter => {
                        if let Some(o) = self.selected_question().and_then(|q| q.options.get(cursor)) {
                            let k = o.key;
                            self.resolve_question(k)?;
                        }
                    }
                    KeyCode::Char(c) if self.selected_question().is_some_and(|q| q.options.iter().any(|o| o.key == c)) => self.resolve_question(c)?,
                    _ => self.modal = Some(Modal::Choose { cursor }),
                }
            }
        }
        Ok(Action::None)
    }
}

/// Open `$VISUAL` / `$EDITOR` (default `vi`) at `line`. The TUI is suspended meanwhile.
fn open_editor(path: &Path, line: usize) -> Result<()> {
    let editor = std::env::var("VISUAL").or_else(|_| std::env::var("EDITOR")).unwrap_or_else(|_| "vi".into());
    let mut parts = editor.split_whitespace();
    let bin = parts.next().unwrap_or("vi");
    let mut cmd = std::process::Command::new(bin);
    cmd.args(parts);
    let name = Path::new(bin).file_name().and_then(|n| n.to_str()).unwrap_or("");
    if ["vi", "vim", "nvim", "nano", "emacs", "hx", "micro", "kak"].contains(&name) {
        cmd.arg(format!("+{line}"));
    }
    let st = cmd.arg(path).status().map_err(|e| anyhow::anyhow!("no pude abrir `{editor}`: {e}"))?;
    if !st.success() {
        anyhow::bail!("`{editor}` salió con error");
    }
    Ok(())
}

pub fn run(root: &Path) -> Result<bool> {
    let mut app = App::new(root)?;
    let mut term = ratatui::try_init()?;
    let mut last = Instant::now();
    let res = (|| -> Result<()> {
        loop {
            term.draw(|f| view::draw(&app, f))?;
            if event::poll(POLL)?
                && let Event::Key(k) = event::read()?
            {
                match app.on_key(k) {
                    Action::Quit => return Ok(()),
                    Action::Edit(p, line) => {
                        ratatui::restore();
                        let r = open_editor(&p, line);
                        term = ratatui::try_init()?;
                        term.clear()?;
                        if let Err(e) = r {
                            app.msg = Some((format!("{e:#}"), true));
                        }
                        app.refresh_if_changed()?;
                    }
                    Action::None => {}
                }
            }
            if last.elapsed() >= REFRESH {
                last = Instant::now();
                if let Err(e) = app.refresh_if_changed() {
                    app.msg = Some((format!("{e:#}"), true));
                }
            }
        }
    })();
    ratatui::restore();
    res.map(|_| true)
}

#[cfg(test)]
mod tests;
