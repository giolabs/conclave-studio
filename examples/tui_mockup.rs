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
    let tabs = Tabs::new(vec![" 1 Tablero ", " 2 Zonas grises ", " 3 Memoria ", " 4 Aprender "])
        .select(tab)
        .style(Style::new().fg(DIM))
        .highlight_style(Style::new().fg(Color::Black).bg(ACCENT).bold())
        .divider(" ")
        .block(Block::bordered().border_type(BorderType::Rounded).title(Line::from(vec![
            Span::styled(" conclave ", Style::new().fg(Color::Black).bg(ACCENT).bold()),
            Span::styled(" giolabs/api-pedidos · main · es · team ", Style::new().fg(DIM)),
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
    if n == 0 { Cell::from("✔ limpio").style(Style::new().fg(OK)) } else { Cell::from(format!("● {n}")).style(Style::new().fg(GREY)) }
}

fn dashboard(f: &mut Frame) {
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(f.area());
    header(f, top, 0);
    let [left, right] = Layout::horizontal([Constraint::Percentage(60), Constraint::Percentage(40)]).areas(body);
    let rows = [
        ("ADR-0001", "accepted", 0, "Paginación por cursor en la API"),
        ("ADR-0002", "accepted", 0, "Auth con Clerk Organizations"),
        ("ADR-0003", "proposed", 2, "Cola de eventos con SQS"),
        ("SPEC-0004", "ready", 0, "Listado de pedidos paginado"),
        ("SPEC-0005", "draft", 5, "Bug: total con descuento duplicado"),
        ("SPEC-0006", "draft", 1, "Exportar pedidos a CSV"),
        ("SPRINT-0003", "planned", 2, "Sprint 3 · 15 al 26 dic"),
    ];
    let table = Table::new(
        rows.iter().map(|(id, st, g, t)| Row::new(vec![Cell::from(*id).bold(), status_cell(st), grey_cell(*g), Cell::from(*t)])),
        [Constraint::Length(12), Constraint::Length(10), Constraint::Length(10), Constraint::Min(10)],
    )
    .header(Row::new(vec!["ID", "Estado", "Grises", "Título"]).style(Style::new().fg(DIM)).bottom_margin(1))
    .row_highlight_style(Style::new().bg(Color::Rgb(30, 41, 59)))
    .highlight_symbol("▶ ")
    .block(Block::bordered().border_type(BorderType::Rounded).title(" Documentos ").title_bottom(Line::from(" 2 ADR aceptados · 1 spec ready · 10 zonas grises ").fg(DIM)));
    let mut st = TableState::default().with_selected(Some(2));
    f.render_stateful_widget(table, left, &mut st);

    let [det, gauge] = Layout::vertical([Constraint::Min(0), Constraint::Length(3)]).areas(right);
    let text = vec![
        Line::from(vec![Span::styled("ADR-0003", Style::new().bold()), Span::raw("  "), Span::styled("proposed · v0.3.0", Style::new().fg(GREY))]),
        Line::from("Cola de eventos con SQS").bold(),
        Line::from(""),
        Line::from(Span::styled("Decision", Style::new().fg(ACCENT).bold())),
        Line::from("Los eventos de pedidos salen por SQS FIFO; nada publica directo a otros servicios."),
        Line::from(""),
        Line::from(Span::styled("Rules", Style::new().fg(ACCENT).bold())),
        Line::from("R-0003-1 MUST publicar vía src/events/publisher.ts"),
        Line::from("R-0003-2 MUST NOT importar @aws-sdk fuera de src/events"),
        Line::from(""),
        Line::from(Span::styled("applies_to", Style::new().fg(ACCENT).bold())),
        Line::from("src/events/**, src/orders/**").fg(DIM),
        Line::from(""),
        Line::from(Span::styled("● 2 zonas grises bloquean accept", Style::new().fg(GREY))),
    ];
    f.render_widget(Paragraph::new(text).wrap(Wrap { trim: true }).block(Block::bordered().border_type(BorderType::Rounded).title(" Detalle ")), det);
    f.render_widget(
        Gauge::default()
            .block(Block::bordered().border_type(BorderType::Rounded).title(" Listo para aceptar "))
            .gauge_style(Style::new().fg(GREY).bg(Color::Rgb(40, 40, 40)))
            .ratio(0.78)
            .label("7 de 9 secciones sin [?]"),
        gauge,
    );
    footer(f, foot, &[("↑↓", "mover"), ("enter", "abrir"), ("n", "nuevo"), ("a", "aceptar"), ("c", "check"), ("/", "buscar"), ("?", "ayuda"), ("q", "salir")]);
}

fn grey_zones(f: &mut Frame) {
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(f.area());
    header(f, top, 1);
    let [left, right] = Layout::horizontal([Constraint::Percentage(42), Constraint::Percentage(58)]).areas(body);
    let items = [
        ("SPEC-0005", "L18", "pregunta", "¿El descuento se aplica antes o después del IVA?"),
        ("SPEC-0005", "L24", "supuesto", "BR-2: el cupón no se combina con otras promos [?]"),
        ("SPEC-0005", "L41", "supuesto", "GIVEN un pedido con 2 cupones [?]"),
        ("ADR-0003", "L15", "supuesto", "SQS FIFO soporta 3000 msg/s con batching [?]"),
        ("ADR-0003", "L52", "pregunta", "¿Quién consume los eventos de reembolso?"),
        ("SPRINT-0003", "L9", "supuesto", "capacity: [?]"),
    ];
    let list: Vec<ListItem> = items
        .iter()
        .map(|(id, l, k, t)| {
            let c = if *k == "pregunta" { ERR } else { GREY };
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
            .block(Block::bordered().border_type(BorderType::Rounded).title(" 10 zonas grises · 3 docs ")),
        left,
        &mut st,
    );
    let code = vec![
        Line::from(vec![Span::styled("SPEC-0005 ", Style::new().bold()), Span::styled("docs/specs/SPEC-0005-total-con-descuento.md", Style::new().fg(DIM))]),
        Line::from(""),
        Line::from(vec![Span::styled(" 14 ", Style::new().fg(DIM)), Span::raw("## Business rules")]).fg(ACCENT),
        Line::from(vec![Span::styled(" 15 ", Style::new().fg(DIM)), Span::raw("1. BR-1: el total nunca es negativo.")]),
        Line::from(vec![Span::styled(" 16 ", Style::new().fg(DIM)), Span::raw("")]),
        Line::from(vec![Span::styled(" 17 ", Style::new().fg(DIM)), Span::raw("## Open questions").fg(ACCENT)]),
        Line::from(vec![Span::styled(" 18 ", Style::new().fg(DIM)), Span::styled("- [ ] ¿El descuento se aplica antes o después del IVA?", Style::new().fg(Color::Black).bg(GREY))]),
        Line::from(""),
        Line::from(Span::styled("Opciones que dejó Claude", Style::new().fg(ACCENT).bold())),
        Line::from("  a) Antes del IVA, como hoy en total.ts:42  ★ recomendada"),
        Line::from("  b) Después del IVA (lo que dice el ticket JIRA-812)"),
        Line::from("  c) Lo decide negocio: dejar la pregunta abierta"),
        Line::from(""),
        Line::from(Span::styled("Elegir una opción la escribe en la spec y tilda la pregunta.", Style::new().fg(DIM))),
    ];
    f.render_widget(Paragraph::new(code).wrap(Wrap { trim: false }).block(Block::bordered().border_type(BorderType::Rounded).title(" Contexto ")), right);
    footer(f, foot, &[("↑↓", "mover"), ("a/b/c", "resolver"), ("e", "abrir en $EDITOR"), ("tab", "siguiente doc"), ("q", "volver")]);
}

fn init_screen(f: &mut Frame) {
    let area = f.area();
    let [top, body, foot] = Layout::vertical([Constraint::Length(3), Constraint::Min(0), Constraint::Length(1)]).areas(area);
    f.render_widget(
        Paragraph::new(Line::from(vec![Span::styled(" conclave init ", Style::new().fg(Color::Black).bg(ACCENT).bold()), Span::styled("  paso 3 de 6", Style::new().fg(DIM))]))
            .block(Block::bordered().border_type(BorderType::Rounded)),
        top,
    );
    let [steps, main] = Layout::horizontal([Constraint::Length(30), Constraint::Min(0)]).areas(body);
    let s = [("✔", "Detectar el repo", OK), ("✔", "Framework SDD", OK), ("▶", "Idioma y equipo", ACCENT), ("·", "Carpetas e IDs", DIM), ("·", "Fuentes de investigación", DIM), ("·", "Primera memoria", DIM)];
    f.render_widget(
        Paragraph::new(s.iter().map(|(m, t, c)| Line::from(vec![Span::styled(format!(" {m} "), Style::new().fg(*c)), Span::styled(*t, Style::new().fg(*c))])).collect::<Vec<_>>())
            .block(Block::bordered().border_type(BorderType::Rounded).title(" Pasos ")),
        steps,
    );
    let [found, q] = Layout::vertical([Constraint::Length(8), Constraint::Min(0)]).areas(main);
    f.render_widget(
        Paragraph::new(vec![
            Line::from(vec![Span::styled("Stack      ", Style::new().fg(DIM)), Span::raw("NestJS · TypeScript · Node.js")]),
            Line::from(vec![Span::styled("Framework  ", Style::new().fg(DIM)), Span::raw("OpenSpec (openspec/)")]),
            Line::from(vec![Span::styled("Harness    ", Style::new().fg(DIM)), Span::raw("CLAUDE.md · .claude/rules/api.md · .claude/rules/testing.md")]),
            Line::from(vec![Span::styled("Markdown   ", Style::new().fg(DIM)), Span::raw("142 archivos · 3 ADR existentes en docs/adr")]),
        ])
        .block(Block::bordered().border_type(BorderType::Rounded).title(" Esto encontré ")),
        found,
    );
    f.render_widget(
        Paragraph::new(vec![
            Line::from("¿Quién usa conclave en este repo?").bold(),
            Line::from(""),
            Line::from(vec![Span::styled("  ○ ", Style::new().fg(DIM)), Span::raw("Solo yo")]),
            Line::from(vec![Span::styled("  ● ", Style::new().fg(ACCENT)), Span::styled("Un equipo", Style::new().fg(ACCENT).bold()), Span::styled("   deciders y aprobación por PR", Style::new().fg(DIM))]),
            Line::from(""),
            Line::from(Span::styled("ℹ En modo equipo, el Team Leader acepta ADRs con `conclave accept`; el resto propone.", Style::new().fg(DIM))),
        ])
        .alignment(Alignment::Left)
        .block(Block::bordered().border_type(BorderType::Rounded).title(" Idioma y equipo ")),
        q,
    );
    footer(f, foot, &[("↑↓", "elegir"), ("enter", "confirmar"), ("esc", "atrás"), ("?", "qué significa esto")]);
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
    let screens = [("Tablero", render(dashboard)), ("Zonas grises", render(grey_zones)), ("Init", render(init_screen))];
    let body: String = screens.iter().map(|(n, h)| format!("<!--SCREEN {n}-->\n<pre>{h}</pre>\n")).collect();
    std::fs::write(&path, body).unwrap();
    eprintln!("escrito {path}");
}
