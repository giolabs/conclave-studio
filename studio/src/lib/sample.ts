// The board shown in a plain browser (vite dev) and used by tests: the example from the
// Team board design in conclave-studio.pen, with task ids as Studio shows them.
import type { Board, BoardCard, Handoff } from "./types";

const card = (id: string, title: string, stage: BoardCard["stage"], holder: BoardCard["holder"], extra: Partial<BoardCard> = {}): BoardCard => ({
  id,
  title,
  stage,
  holder,
  implementer: null,
  status: null,
  grey_zones: 0,
  needs_you: false,
  ...extra,
});

const MINUTE = 60_000;
export const SAMPLE_NOW = Date.UTC(2026, 11, 10, 15, 0);

const handoff = (from: Handoff["from"], to: Handoff["to"], artifact: string, stage: Handoff["stage"], minutesAgo: number, note: string | null = null): Handoff => ({
  from,
  to,
  artifact,
  stage,
  note,
  at_ms: SAMPLE_NOW - minutesAgo * MINUTE,
});

export const SAMPLE_BOARD: Board = {
  initialized: true,
  cards: [
    card("IDEA-0014", "Passwordless login for invited users", "idea", "pm", { status: "draft", grey_zones: 2 }),
    card("IDEA-0015", "Export sprint report as PDF", "idea", "pm", { status: "draft" }),
    card("ADR-0005", "Auth with Clerk", "adr", "po", { status: "proposed", needs_you: true }),
    card("ADR-0006", "Event bus: NATS vs Postgres LISTEN", "adr", "tech_lead", { status: "proposed", grey_zones: 3 }),
    card("SPEC-0003", "Session & org model", "spec", "po", { status: "draft", needs_you: true }),
    card("SPEC-0004", "Invite flow", "spec", "tech_lead", { status: "draft" }),
    card("SPEC-0002 · T1", "Clerk webhook receiver", "tasks", "backend", { implementer: "backend" }),
    card("SPEC-0002 · T2", "Org switcher UI", "tasks", "frontend", { implementer: "frontend" }),
    card("SPEC-0002 · T3", "Sign-in screens", "code", "designer", { implementer: "designer" }),
    card("SPEC-0001 · T4", "Sprint burndown endpoint", "code", "backend", { implementer: "backend" }),
    card("SPEC-0001 · T5", "Board drag & drop", "code", "frontend", { implementer: "frontend" }),
    card("SPEC-0001 · T2", "ADR status badges", "review", "qa", { implementer: "frontend" }),
    card("ADR-0004", "Markdown as source of truth", "done", "po", { status: "accepted" }),
    card("SPEC-0001 · T1", "Repo sync daemon", "done", "po", { implementer: "backend" }),
  ],
  activity: [
    { handoff: handoff("tech_lead", "po", "ADR-0005", "adr", 0), title: "Auth with Clerk" },
    { handoff: handoff("backend", "qa", "SPEC-0001 · T2", "review", 2), title: "ADR status badges" },
    { handoff: handoff("po", "designer", "SPEC-0002 · T3", "tasks", 11), title: "Sign-in screens" },
    { handoff: handoff("tech_lead", "po", "SPEC-0003", "spec", 18), title: "Session & org model" },
    { handoff: handoff("po", "tech_lead", "ADR-0004", "spec", 60), title: "Markdown as source of truth" },
  ],
};
