//! Rendering. Reads `App`, never mutates it.

use super::wizard::{Field, Wizard};
use super::{App, GreyKind, Modal, Tab};
use conclave::grey;
use conclave::doc::Kind;
use ratatui::{
    Frame,
    layout::{Constraint, Layout, Rect},
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span},
    widgets::{Block, BorderType, Cell, Clear, Gauge, List, ListItem, ListState, Paragraph, Row, Table, TableState, Tabs, Wrap},
};

const ACCENT: Color = Color::Rgb(96, 165, 250);
const GREY: Color = Color::Rgb(250, 204, 21);
const OK: Color = Color::Rgb(74, 222, 128);
const ERR: Color = Color::Rgb(248, 113, 113);
const DIM: Color = Color::Rgb(120, 128, 140);
const SEL: Color = Color::Rgb(30, 41, 59);

fn block(title: impl Into<Line<'static>>) -> Block<'static> {
    Block::bordered().border_type(BorderType::Rounded).title(title)
}

pub fn draw(app: &App, f: &mut Frame) {
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(f.area());
    if let Some(w) = &app.wizard {
        wizard(w, f, top, body);
        footer(f, foot, &[("↑↓", "choose"), ("space", "toggle"), ("enter", "next"), ("esc", "back")], app.msg.as_ref());
        return;
    }
    header(app, f, top);
    match app.tab {
        Tab::Board => {
            board(app, f, body);
            footer(f, foot, &[("↑↓", "move"), ("enter", "grey zones"), ("a", "accept"), ("e", "edit"), ("tab", "view"), ("q", "quit")], app.msg.as_ref());
        }
        Tab::Grey => {
            grey_zones(app, f, body);
            footer(f, foot, &[("↑↓", "move"), ("enter", "resolve"), ("a-z", "choose option"), ("e", "edit"), ("tab", "view"), ("q", "quit")], app.msg.as_ref());
        }
    }
    if let Some(m) = &app.modal {
        modal(app, m, f);
    }
}

fn header(app: &App, f: &mut Frame, area: Rect) {
    let repo = app.root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let mut info = vec![repo];
    if let Some(b) = &app.branch {
        info.push(b.clone());
    }
    if let Some(c) = &app.cfg {
        info.push(c.lang.clone());
        info.push(c.team_mode.clone());
    }
    let grey_total = app.grey.len();
    let tabs = Tabs::new(vec![" 1 Dashboard ".to_string(), format!(" 2 Grey zones ({grey_total}) ")])
        .select(if app.tab == Tab::Board { 0 } else { 1 })
        .style(Style::new().fg(DIM))
        .highlight_style(Style::new().fg(Color::Black).bg(ACCENT).bold())
        .divider(" ")
        .block(block(Line::from(vec![Span::styled(" conclave ", Style::new().fg(Color::Black).bg(ACCENT).bold()), Span::styled(format!(" {} ", info.join(" · ")), Style::new().fg(DIM))])));
    f.render_widget(tabs, area);
}

fn footer(f: &mut Frame, area: Rect, keys: &[(&str, &str)], msg: Option<&(String, bool)>) {
    let mut spans = vec![];
    for (k, d) in keys {
        spans.push(Span::styled(format!(" {k} "), Style::new().fg(Color::Black).bg(DIM)));
        spans.push(Span::styled(format!(" {d}  "), Style::new().fg(DIM)));
    }
    if let Some((m, err)) = msg {
        spans.push(Span::styled(m.clone(), Style::new().fg(if *err { ERR } else { OK })));
    }
    f.render_widget(Paragraph::new(Line::from(spans)), area);
}

fn status_color(s: &str) -> Color {
    match s {
        "accepted" | "ready" | "active" | "done" | "closed" => OK,
        "proposed" | "draft" | "planned" => GREY,
        _ => DIM,
    }
}

fn board(app: &App, f: &mut Frame, area: Rect) {
    if app.rows.is_empty() {
        let text = vec![
            Line::from("No ADRs, specs or sprints yet.").bold(),
            Line::from(""),
            Line::from("In Claude Code: /conclave-sdd:adr or /conclave-sdd:spec"),
            Line::from("In the terminal: conclave new adr \"title\""),
            Line::from(""),
            Line::from(Span::styled("This dashboard updates on its own when they show up.", Style::new().fg(DIM))),
        ];
        f.render_widget(Paragraph::new(text).block(block(" Documents ")), area);
        return;
    }
    let [left, right] = Layout::horizontal([Constraint::Percentage(60), Constraint::Percentage(40)]).areas(area);
    let rows = app.rows.iter().enumerate().map(|(i, r)| {
        let st = r.doc.status.clone().unwrap_or_else(|| "?".into());
        let g = app.grey_count(i);
        let flag = if !r.report.errors.is_empty() {
            Cell::from(format!("✖ {}", r.report.errors.len())).style(Style::new().fg(ERR))
        } else if g > 0 {
            Cell::from(format!("● {g}")).style(Style::new().fg(GREY))
        } else {
            Cell::from("✔ limpio").style(Style::new().fg(OK))
        };
        let title = r.doc.title.clone().unwrap_or_default();
        let title = r.doc.id.as_deref().and_then(|id| title.strip_prefix(&format!("{id}: ")).map(str::to_string)).unwrap_or(title);
        Row::new(vec![Cell::from(r.doc.id.clone().unwrap_or_else(|| "?".into())).bold(), Cell::from(st.clone()).style(Style::new().fg(status_color(&st))), flag, Cell::from(title)])
    });
    let finals = app.rows.iter().filter(|r| matches!((r.doc.kind, r.doc.status.as_deref()), (Some(Kind::Idea), Some("ready")) | (Some(Kind::Adr), Some("accepted")) | (Some(Kind::Spec), Some("ready" | "done")))).count();
    let table = Table::new(rows, [Constraint::Length(12), Constraint::Length(10), Constraint::Length(9), Constraint::Min(10)])
        .header(Row::new(vec!["ID", "Status", "Grey", "Title"]).style(Style::new().fg(DIM)).bottom_margin(1))
        .row_highlight_style(Style::new().bg(SEL))
        .highlight_symbol("▶ ")
        .block(block(" Documents ").title_bottom(Line::from(format!(" {} docs · {finals} accepted/ready · {} grey zones ", app.rows.len(), app.grey.len())).fg(DIM)));
    let mut st = TableState::default().with_selected(Some(app.sel_doc));
    f.render_stateful_widget(table, left, &mut st);
    detail(app, f, right);
}

fn detail(app: &App, f: &mut Frame, area: Rect) {
    let r = &app.rows[app.sel_doc];
    let d = &r.doc;
    let [det, gauge] = Layout::vertical([Constraint::Min(0), Constraint::Length(3)]).areas(area);
    let st = d.status.clone().unwrap_or_else(|| "?".into());
    let ver = d.fm("version").map(|v| format!(" · v{v}")).unwrap_or_default();
    let mut text = vec![
        Line::from(vec![Span::styled(d.id.clone().unwrap_or_default(), Style::new().bold()), Span::raw("  "), Span::styled(format!("{st}{ver}"), Style::new().fg(status_color(&st)))]),
        Line::from(Span::styled(d.path.clone(), Style::new().fg(DIM))),
        Line::from(""),
    ];
    let sec = |name: &str, text: &mut Vec<Line<'static>>, max: usize| {
        let lines = grey::section(&r.raw, name);
        if lines.is_empty() {
            return;
        }
        text.push(Line::from(Span::styled(name.to_string(), Style::new().fg(ACCENT).bold())));
        for l in lines.into_iter().take(max) {
            text.push(Line::from(l));
        }
        text.push(Line::from(""));
    };
    match d.kind {
        Some(Kind::Adr) => {
            sec("Decision", &mut text, 3);
            sec("Rules", &mut text, 6);
            if let Some(a) = d.fm("applies_to") {
                text.push(Line::from(Span::styled("applies_to", Style::new().fg(ACCENT).bold())));
                text.push(Line::from(Span::styled(a.to_string(), Style::new().fg(DIM))));
                text.push(Line::from(""));
            }
        }
        Some(Kind::Idea) => {
            sec("Problem", &mut text, 3);
            sec("Outcome", &mut text, 3);
        }
        Some(Kind::Spec) => {
            sec("Why", &mut text, 3);
            sec("Scope", &mut text, 4);
        }
        _ => sec("Goal", &mut text, 3),
    }
    for e in &r.report.errors {
        text.push(Line::from(Span::styled(format!("✖ {e}"), Style::new().fg(ERR))));
    }
    let g = r.report.blockers.len();
    if g > 0 {
        text.push(Line::from(Span::styled(format!("● {g} grey zone(s) block the final status · enter to see them"), Style::new().fg(GREY))));
    }
    f.render_widget(Paragraph::new(text).wrap(Wrap { trim: true }).block(block(" Details ")), det);
    let (clean, total) = grey::section_stats(&r.raw);
    let ratio = if total == 0 { 0.0 } else { clean as f64 / total as f64 };
    let ready = r.report.errors.is_empty() && g == 0;
    f.render_widget(
        Gauge::default()
            .block(block(" Ready to accept "))
            .gauge_style(Style::new().fg(if ready { OK } else { GREY }).bg(Color::Rgb(40, 40, 40)))
            .ratio(ratio)
            .label(format!("{clean} of {total} sections without grey zones")),
        gauge,
    );
}

fn grey_zones(app: &App, f: &mut Frame, area: Rect) {
    if app.grey.is_empty() {
        let text = vec![Line::from(Span::styled("✔ No grey zones.", Style::new().fg(OK).bold())), Line::from(""), Line::from("Draft docs can be accepted from the dashboard (key a).")];
        f.render_widget(Paragraph::new(text).block(block(" Grey zones ")), area);
        return;
    }
    let [left, right] = Layout::horizontal([Constraint::Percentage(42), Constraint::Percentage(58)]).areas(area);
    let items: Vec<ListItem> = app
        .grey
        .iter()
        .map(|g| {
            let id = app.rows[g.row].doc.id.clone().unwrap_or_default();
            let (label, color, text) = match &g.kind {
                GreyKind::Question(q) => (if q.options.is_empty() { "question".to_string() } else { format!("question · {} options", q.options.len()) }, ERR, q.text.clone()),
                GreyKind::Assumption(t) => ("assumption".to_string(), GREY, t.clone()),
                GreyKind::Other(t) => ("lint".to_string(), GREY, t.clone()),
            };
            ListItem::new(vec![
                Line::from(vec![Span::styled(format!("{id} "), Style::new().bold()), Span::styled(format!("L{} ", g.line), Style::new().fg(DIM)), Span::styled(label, Style::new().fg(color))]),
                Line::from(format!("  {text}")),
            ])
        })
        .collect();
    let docs = {
        let mut v: Vec<usize> = app.grey.iter().map(|g| g.row).collect();
        v.dedup();
        v.len()
    };
    let mut st = ListState::default().with_selected(Some(app.sel_grey));
    f.render_stateful_widget(
        List::new(items).highlight_style(Style::new().bg(SEL)).highlight_symbol("▶ ").block(block(format!(" {} grey zones · {docs} docs ", app.grey.len()))),
        left,
        &mut st,
    );
    grey_detail(app, f, right);
}

/// Right pane of the grey-zones view: the selected zone in its document, and how to resolve it.
fn grey_detail(app: &App, f: &mut Frame, right: Rect) {
    let g = &app.grey[app.sel_grey];
    let r = &app.rows[g.row];
    let mut text = vec![Line::from(vec![Span::styled(format!("{} ", r.doc.id.clone().unwrap_or_default()), Style::new().bold()), Span::styled(r.doc.path.clone(), Style::new().fg(DIM))]), Line::from("")];
    let lines: Vec<&str> = r.raw.split('\n').collect();
    let from = g.line.saturating_sub(4).max(1);
    let to = (g.line + 3).min(lines.len());
    for n in from..=to {
        let l = lines.get(n - 1).copied().unwrap_or("").trim_end_matches('\r');
        let style = if n == g.line { Style::new().fg(Color::Black).bg(GREY) } else if l.starts_with("## ") { Style::new().fg(ACCENT) } else { Style::new() };
        text.push(Line::from(vec![Span::styled(format!("{n:>4} "), Style::new().fg(DIM)), Span::styled(l.to_string(), style)]));
    }
    text.push(Line::from(""));
    match &g.kind {
        GreyKind::Question(q) if !q.options.is_empty() => {
            text.push(Line::from(Span::styled("Options left by Claude", Style::new().fg(ACCENT).bold())));
            for o in &q.options {
                let star = if o.recommended { Span::styled("  ★ recommended", Style::new().fg(OK)) } else { Span::raw("") };
                text.push(Line::from(vec![Span::raw(format!("  {}) {}", o.key, o.text)), star]));
            }
            text.push(Line::from(""));
            text.push(Line::from(Span::styled("Choosing an option writes it into the document and checks the question.", Style::new().fg(DIM))));
        }
        GreyKind::Question(_) => {
            text.push(Line::from(Span::styled("No options. Ask Claude to propose options in the `  - a) ...` format, or resolve it with `e`.", Style::new().fg(DIM))));
        }
        GreyKind::Other(_) => {
            text.push(Line::from(Span::styled("Fix it by editing the document: e opens it at this line.", Style::new().fg(DIM))));
        }
        GreyKind::Assumption(_) => {
            text.push(Line::from(Span::styled("Agent assumption. enter confirms it as is (removes the [?]); e opens it to fix it.", Style::new().fg(DIM))));
        }
    }
    f.render_widget(Paragraph::new(text).wrap(Wrap { trim: false }).block(block(" Context ")), right);
}

fn centered(area: Rect, w: u16, h: u16) -> Rect {
    let w = w.min(area.width);
    let h = h.min(area.height);
    Rect { x: area.x + (area.width - w) / 2, y: area.y + (area.height - h) / 2, width: w, height: h }
}

fn modal(app: &App, m: &Modal, f: &mut Frame) {
    let (title, lines): (&str, Vec<Line>) = match m {
        Modal::Confirm { text, .. } => {
            let mut l: Vec<Line> = text.lines().map(|x| Line::from(x.to_string())).collect();
            l.push(Line::from(""));
            l.push(Line::from(vec![Span::styled(" y ", Style::new().fg(Color::Black).bg(OK)), Span::raw(" yes   "), Span::styled(" n ", Style::new().fg(Color::Black).bg(DIM)), Span::raw(" no")]));
            (" Confirm ", l)
        }
        Modal::Choose { cursor } => {
            let Some(GreyKind::Question(q)) = app.grey.get(app.sel_grey).map(|g| &g.kind) else { return };
            let mut l = vec![Line::from(q.text.clone()).bold(), Line::from("")];
            for (i, o) in q.options.iter().enumerate() {
                let style = if i == *cursor { Style::new().fg(Color::Black).bg(ACCENT) } else { Style::new() };
                let star = if o.recommended { " ★" } else { "" };
                l.push(Line::from(Span::styled(format!(" {}) {}{star} ", o.key, o.text), style)));
            }
            l.push(Line::from(""));
            l.push(Line::from(Span::styled("enter chooses · esc cancels", Style::new().fg(DIM))));
            (" Resolve ", l)
        }
    };
    let area = centered(f.area(), 72, lines.len() as u16 + 4);
    f.render_widget(Clear, area);
    f.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }).block(block(title).border_style(Style::new().fg(ACCENT))), area);
}

fn wizard(w: &Wizard, f: &mut Frame, top: Rect, body: Rect) {
    f.render_widget(
        Paragraph::new(Line::from(vec![Span::styled(" conclave init ", Style::new().fg(Color::Black).bg(ACCENT).bold()), Span::styled(format!("  step {} of {}", w.cur + 1, w.steps.len()), Style::new().fg(DIM))])).block(block("")),
        top,
    );
    let [steps, main] = Layout::horizontal([Constraint::Length(30), Constraint::Min(0)]).areas(body);
    let items: Vec<Line> = w
        .steps
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let (m, c) = if i < w.cur { ("✔", OK) } else if i == w.cur { ("▶", ACCENT) } else { ("·", DIM) };
            Line::from(vec![Span::styled(format!(" {m} "), Style::new().fg(c)), Span::styled(s.title, Style::new().fg(c))])
        })
        .collect();
    f.render_widget(Paragraph::new(items).block(block(" Steps ")), steps);
    let [found, q] = Layout::vertical([Constraint::Length(7), Constraint::Min(0)]).areas(main);
    let or_dash = |v: &[String], none: &str| if v.is_empty() { none.to_string() } else { v.join(" · ") };
    f.render_widget(
        Paragraph::new(vec![
            Line::from(vec![Span::styled("Stack      ", Style::new().fg(DIM)), Span::raw(or_dash(&w.det.stack, "not detected"))]),
            Line::from(vec![Span::styled("Framework  ", Style::new().fg(DIM)), Span::raw(w.det.framework.clone())]),
            Line::from(vec![Span::styled("Harness    ", Style::new().fg(DIM)), Span::raw(or_dash(&w.det.harness, "none (no CLAUDE.md)"))]),
            Line::from(vec![Span::styled("Markdown   ", Style::new().fg(DIM)), Span::raw(format!("{} files", w.markdown))]),
        ])
        .wrap(Wrap { trim: true })
        .block(block(" What I found ")),
        found,
    );
    let s = &w.steps[w.cur];
    let mut lines = vec![Line::from(s.title).bold(), Line::from("")];
    match &s.field {
        Field::Select(o, i) => {
            for (n, (_, label, hint)) in o.iter().enumerate() {
                let on = n == *i;
                lines.push(Line::from(vec![
                    Span::styled(if on { "  ● " } else { "  ○ " }, Style::new().fg(if on { ACCENT } else { DIM })),
                    Span::styled(label.clone(), if on { Style::new().fg(ACCENT).add_modifier(Modifier::BOLD) } else { Style::new() }),
                    Span::styled(format!("   {hint}"), Style::new().fg(DIM)),
                ]));
            }
        }
        Field::Multi(o, i, checked) => {
            for (n, (_, label, hint)) in o.iter().enumerate() {
                let mark = if checked[n] { "  [x] " } else { "  [ ] " };
                let style = if n == *i { Style::new().fg(ACCENT).add_modifier(Modifier::BOLD) } else { Style::new() };
                lines.push(Line::from(vec![Span::styled(mark, style), Span::styled(label.clone(), style), Span::styled(format!("   {hint}"), Style::new().fg(DIM))]));
            }
        }
        Field::Text(t) => lines.push(Line::from(vec![Span::raw("  "), Span::styled(format!("{t}█"), Style::new().fg(ACCENT))])),
    }
    lines.push(Line::from(""));
    lines.push(Line::from(Span::styled(format!("ℹ {}", s.help), Style::new().fg(DIM))));
    f.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }).block(block(format!(" {} ", s.title))), q);
}
