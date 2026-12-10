//! Renders the proposed `conclave tui` screens with ratatui into an off-screen
//! buffer and writes them as HTML, so they can be reviewed before building the TUI.
//! Run: cargo run --example tui_mockup -- out.html
use ratatui::{
    Terminal,
    backend::TestBackend,
    buffer::Buffer,
    layout::{Alignment, Constraint, Layout, Rect},
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span},
    widgets::{Block, BorderType, Cell, Gauge, List, ListItem, ListState, Paragraph, Row, Table, TableState, Tabs, Wrap},
    Frame,
};

const W: u16 = 110;
const H: u16 = 26;
const ACCENT: Color = Color::Rgb(96, 165, 250);
const GREY: Color = Color::Rgb(250, 204, 21);
const OK: Color = Color::Rgb(74, 222, 128);
const ERR: Color = Color::Rgb(248, 113, 113);
const DIM: Color = Color::Rgb(120, 128, 140);

fn header(f: &mut Frame, area: Rect, tab: usize) {
    let tabs = Tabs::new(vec![" 1 Dashboard ", " 2 Grey zones ", " 3 Memory ", " 4 Learn "])
        .select(tab)
        .style(Style::new().fg(DIM))
        .highlight_style(Style::new().fg(Color::Black).bg(ACCENT).bold())
        .divider(" ")
        .block(Block::bordered().border_type(BorderType::Rounded).title(Line::from(vec![
            Span::styled(" conclave ", Style::new().fg(Color::Black).bg(ACCENT).bold()),
            Span::styled(" acme/orders-api · main · en · team ", Style::new().fg(DIM)),
        ])));
    f.render_widget(tabs, area);
}

fn footer(f: &mut Frame, area: Rect, keys: &[(&str, &str)]) {
    let mut spans = vec![];
    for (k, d) in keys {
        spans.push(Span::styled(format!(" {k} "), Style::new().fg(Color::Black).bg(DIM)));
        spans.push(Span::styled(format!(" {d}  "), Style::new().fg(DIM)));
    }
    f.render_widget(Paragraph::new(Line::from(spans)), area);
}

fn status_cell(s: &str) -> Cell<'static> {
    let c = match s {
        "accepted" | "ready" | "active" => OK,
        "proposed" | "draft" | "planned" => GREY,
        _ => DIM,
    };
    Cell::from(s.to_string()).style(Style::new().fg(c))
}

fn grey_cell(n: u32) -> Cell<'static> {
    if n == 0 { Cell::from("✔ clean").style(Style::new().fg(OK)) } else { Cell::from(format!("● {n}")).style(Style::new().fg(GREY)) }
}

fn dashboard(f: &mut Frame) {
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(f.area());
    header(f, top, 0);
    let [left, right] = Layout::horizontal([Constraint::Percentage(60), Constraint::Percentage(40)]).areas(body);
    let rows = [
        ("ADR-0001", "accepted", 0, "Cursor pagination in the API"),
        ("ADR-0002", "accepted", 0, "Auth with Clerk Organizations"),
        ("ADR-0003", "proposed", 2, "Event queue with SQS"),
        ("SPEC-0004", "ready", 0, "Paginated order list"),
        ("SPEC-0005", "draft", 5, "Bug: total with duplicated discount"),
        ("SPEC-0006", "draft", 1, "Export orders to CSV"),
        ("SPRINT-0003", "planned", 2, "Sprint 3 · Dec 15 to 26"),
    ];
    let table = Table::new(
        rows.iter().map(|(id, st, g, t)| Row::new(vec![Cell::from(*id).bold(), status_cell(st), grey_cell(*g), Cell::from(*t)])),
        [Constraint::Length(12), Constraint::Length(10), Constraint::Length(10), Constraint::Min(10)],
    )
    .header(Row::new(vec!["ID", "Status", "Grey", "Title"]).style(Style::new().fg(DIM)).bottom_margin(1))
    .row_highlight_style(Style::new().bg(Color::Rgb(30, 41, 59)))
    .highlight_symbol("▶ ")
    .block(Block::bordered().border_type(BorderType::Rounded).title(" Documents ").title_bottom(Line::from(" 2 ADR accepted · 1 spec ready · 10 grey zones ").fg(DIM)));
    let mut st = TableState::default().with_selected(Some(2));
    f.render_stateful_widget(table, left, &mut st);

    let [det, gauge] = Layout::vertical([Constraint::Min(0), Constraint::Length(3)]).areas(right);
    let text = vec![
        Line::from(vec![Span::styled("ADR-0003", Style::new().bold()), Span::raw("  "), Span::styled("proposed · v0.3.0", Style::new().fg(GREY))]),
        Line::from("Event queue with SQS").bold(),
        Line::from(""),
        Line::from(Span::styled("Decision", Style::new().fg(ACCENT).bold())),
        Line::from("Order events go out through SQS FIFO; nothing publishes directly to other services."),
        Line::from(""),
        Line::from(Span::styled("Rules", Style::new().fg(ACCENT).bold())),
        Line::from("R-0003-1 MUST publish through src/events/publisher.ts"),
        Line::from("R-0003-2 MUST NOT import @aws-sdk outside src/events"),
        Line::from(""),
        Line::from(Span::styled("applies_to", Style::new().fg(ACCENT).bold())),
        Line::from("src/events/**, src/orders/**").fg(DIM),
        Line::from(""),
        Line::from(Span::styled("● 2 grey zones block accept", Style::new().fg(GREY))),
    ];
    f.render_widget(Paragraph::new(text).wrap(Wrap { trim: true }).block(Block::bordered().border_type(BorderType::Rounded).title(" Details ")), det);
    f.render_widget(
        Gauge::default()
            .block(Block::bordered().border_type(BorderType::Rounded).title(" Ready to accept "))
            .gauge_style(Style::new().fg(GREY).bg(Color::Rgb(40, 40, 40)))
            .ratio(0.78)
            .label("7 of 9 sections without [?]"),
        gauge,
    );
    footer(f, foot, &[("↑↓", "move"), ("enter", "open"), ("n", "new"), ("a", "accept"), ("c", "check"), ("/", "search"), ("?", "help"), ("q", "quit")]);
}

fn grey_zones(f: &mut Frame) {
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(f.area());
    header(f, top, 1);
    let [left, right] = Layout::horizontal([Constraint::Percentage(42), Constraint::Percentage(58)]).areas(body);
    let items = [
        ("SPEC-0005", "L18", "question", "Is the discount applied before or after VAT?"),
        ("SPEC-0005", "L24", "assumption", "BR-2: the coupon does not stack with other promos [?]"),
        ("SPEC-0005", "L41", "assumption", "GIVEN an order with 2 coupons [?]"),
        ("ADR-0003", "L15", "assumption", "SQS FIFO supports 3000 msg/s with batching [?]"),
        ("ADR-0003", "L52", "question", "Who consumes the refund events?"),
        ("SPRINT-0003", "L9", "assumption", "capacity: [?]"),
    ];
    let list: Vec<ListItem> = items
        .iter()
        .map(|(id, l, k, t)| {
            let c = if *k == "question" { ERR } else { GREY };
            ListItem::new(vec![
                Line::from(vec![Span::styled(format!("{id} "), Style::new().bold()), Span::styled(format!("{l} "), Style::new().fg(DIM)), Span::styled(*k, Style::new().fg(c))]),
                Line::from(format!("  {t}")),
            ])
        })
        .collect();
    let mut st = ListState::default().with_selected(Some(0));
    f.render_stateful_widget(
        List::new(list)
            .highlight_style(Style::new().bg(Color::Rgb(30, 41, 59)))
            .highlight_symbol("▶ ")
            .block(Block::bordered().border_type(BorderType::Rounded).title(" 10 grey zones · 3 docs ")),
        left,
        &mut st,
    );
    let code = vec![
        Line::from(vec![Span::styled("SPEC-0005 ", Style::new().bold()), Span::styled("docs/specs/SPEC-0005-total-with-discount.md", Style::new().fg(DIM))]),
        Line::from(""),
        Line::from(vec![Span::styled(" 14 ", Style::new().fg(DIM)), Span::raw("## Business rules")]).fg(ACCENT),
        Line::from(vec![Span::styled(" 15 ", Style::new().fg(DIM)), Span::raw("1. BR-1: the total is never negative.")]),
        Line::from(vec![Span::styled(" 16 ", Style::new().fg(DIM)), Span::raw("")]),
        Line::from(vec![Span::styled(" 17 ", Style::new().fg(DIM)), Span::raw("## Open questions").fg(ACCENT)]),
        Line::from(vec![Span::styled(" 18 ", Style::new().fg(DIM)), Span::styled("- [ ] Is the discount applied before or after VAT?", Style::new().fg(Color::Black).bg(GREY))]),
        Line::from(""),
        Line::from(Span::styled("Options left by Claude", Style::new().fg(ACCENT).bold())),
        Line::from("  a) Before VAT, as total.ts:42 does today  ★ recommended"),
        Line::from("  b) After VAT (what ticket JIRA-812 says)"),
        Line::from("  c) Business decides: leave the question open"),
        Line::from(""),
        Line::from(Span::styled("Choosing an option writes it into the spec and checks the question.", Style::new().fg(DIM))),
    ];
    f.render_widget(Paragraph::new(code).wrap(Wrap { trim: false }).block(Block::bordered().border_type(BorderType::Rounded).title(" Context ")), right);
    footer(f, foot, &[("↑↓", "move"), ("a/b/c", "resolve"), ("e", "open in $EDITOR"), ("tab", "next doc"), ("q", "back")]);
}

fn init_screen(f: &mut Frame) {
    let area = f.area();
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(area);
    f.render_widget(
        Paragraph::new(Line::from(vec![Span::styled(" conclave init ", Style::new().fg(Color::Black).bg(ACCENT).bold()), Span::styled("  step 3 of 6", Style::new().fg(DIM))]))
            .block(Block::bordered().border_type(BorderType::Rounded)),
        top,
    );
    let [steps, main] = Layout::horizontal([Constraint::Length(30), Constraint::Min(0)]).areas(body);
    let s = [("✔", "Detect the repo", OK), ("✔", "Framework SDD", OK), ("▶", "Language and team", ACCENT), ("·", "Folders and IDs", DIM), ("·", "Research sources", DIM), ("·", "First memory", DIM)];
    f.render_widget(
        Paragraph::new(s.iter().map(|(m, t, c)| Line::from(vec![Span::styled(format!(" {m} "), Style::new().fg(*c)), Span::styled(*t, Style::new().fg(*c))])).collect::<Vec<_>>())
            .block(Block::bordered().border_type(BorderType::Rounded).title(" Steps ")),
        steps,
    );
    let [found, q] = Layout::vertical([Constraint::Length(8), Constraint::Min(0)]).areas(main);
    f.render_widget(
        Paragraph::new(vec![
            Line::from(vec![Span::styled("Stack      ", Style::new().fg(DIM)), Span::raw("NestJS · TypeScript · Node.js")]),
            Line::from(vec![Span::styled("Framework  ", Style::new().fg(DIM)), Span::raw("OpenSpec (openspec/)")]),
            Line::from(vec![Span::styled("Harness    ", Style::new().fg(DIM)), Span::raw("CLAUDE.md · .claude/rules/api.md · .claude/rules/testing.md")]),
            Line::from(vec![Span::styled("Markdown   ", Style::new().fg(DIM)), Span::raw("142 files · 3 existing ADRs in docs/adr")]),
        ])
        .block(Block::bordered().border_type(BorderType::Rounded).title(" What I found ")),
        found,
    );
    f.render_widget(
        Paragraph::new(vec![
            Line::from("Who uses conclave in this repo?").bold(),
            Line::from(""),
            Line::from(vec![Span::styled("  ○ ", Style::new().fg(DIM)), Span::raw("Just me")]),
            Line::from(vec![Span::styled("  ● ", Style::new().fg(ACCENT)), Span::styled("A team", Style::new().fg(ACCENT).bold()), Span::styled("   deciders and approval via PR", Style::new().fg(DIM))]),
            Line::from(""),
            Line::from(Span::styled("ℹ In team mode, the Team Leader accepts ADRs with `conclave accept`; everyone else proposes.", Style::new().fg(DIM))),
        ])
        .alignment(Alignment::Left)
        .block(Block::bordered().border_type(BorderType::Rounded).title(" Language and team ")),
        q,
    );
    footer(f, foot, &[("↑↓", "choose"), ("enter", "confirm"), ("esc", "back"), ("?", "what does this mean")]);
}

fn hex(c: Color, default: &str) -> String {
    match c {
        Color::Reset => default.into(),
        Color::Rgb(r, g, b) => format!("#{r:02x}{g:02x}{b:02x}"),
        Color::Black => "#0b0f14".into(),
        Color::White => "#e5e7eb".into(),
        Color::Gray => "#9ca3af".into(),
        Color::DarkGray => "#4b5563".into(),
        _ => default.into(),
    }
}

fn to_html(buf: &Buffer) -> String {
    let mut out = String::new();
    for y in 0..buf.area.height {
        let mut x = 0;
        while x < buf.area.width {
            let c = &buf[(x, y)];
            let style = (c.fg, c.bg, c.modifier);
            let mut text = String::new();
            while x < buf.area.width {
                let d = &buf[(x, y)];
                if (d.fg, d.bg, d.modifier) != style {
                    break;
                }
                text.push_str(d.symbol());
                x += 1;
            }
            let esc = text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
            let bold = if style.2.contains(Modifier::BOLD) { "font-weight:700;" } else { "" };
            out.push_str(&format!("<span style=\"color:{};background:{};{bold}\">{esc}</span>", hex(style.0, "#d1d5db"), hex(style.1, "transparent")));
        }
        out.push('\n');
    }
    out
}

fn render(draw: fn(&mut Frame)) -> String {
    let mut t = Terminal::new(TestBackend::new(W, H)).unwrap();
    t.draw(draw).unwrap();
    to_html(t.backend().buffer())
}

fn main() {
    let path = std::env::args().nth(1).unwrap_or_else(|| "tui-mockup.html".into());
    let screens = [("Dashboard", render(dashboard)), ("Grey zones", render(grey_zones)), ("Init", render(init_screen))];
    let body: String = screens.iter().map(|(n, h)| format!("<!--SCREEN {n}-->\n<pre>{h}</pre>\n")).collect();
    std::fs::write(&path, body).unwrap();
    eprintln!("wrote {path}");
}
