// Live bot state from the `BotEvent` stream (R-0003-4). The UI never knows which runtime
// produced an event: it reads the same envelope for Claude Code and Codex.
import { STATUS_LABELS } from "./format";
import type { BotStatus, Role } from "./types";

export type Action =
  | { kind: "command"; command: string }
  | { kind: "edit_file"; path: string }
  | { kind: "read_file"; path: string }
  | { kind: "search"; query: string }
  | { kind: "other"; name: string };

export type BotEvent =
  | { type: "session_started"; session_id: string; model: string | null }
  | { type: "text_delta"; text: string }
  | { type: "text"; text: string }
  | { type: "thinking" }
  | { type: "action_started"; call_id: string; action: Action }
  | { type: "action_finished"; call_id: string; ok: boolean; output: string }
  | { type: "approval_requested"; request_id: string; action: Action; reason: string | null }
  | { type: "permission_denied"; tool: string; detail: string }
  | { type: "turn_completed"; ok: boolean; summary: string; duration_ms: number | null; cost_usd: number | null }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "warning"; message: string };

/** Must match BOT_EVENT_VERSION in studio/src-tauri/src/event.rs. */
export const BOT_EVENT_VERSION = 2;

export interface Envelope {
  v: number;
  bot: Role;
  event: BotEvent;
}

export interface BotLive {
  status: BotStatus;
  /** What the avatar says: "editing auth.rs", "running tests". */
  action: string | null;
  /** Agent text of the current message, as it is written. */
  streaming: string;
  /** The last complete agent message. */
  lastText: string | null;
  /** An approval the runtime waits for, answered in Bot detail. */
  approval: { requestId: string; action: string } | null;
  /** While paused: the status to go back to on resume. */
  before?: BotStatus;
}

export type Bots = Partial<Record<Role, BotLive>>;

const IDLE: BotLive = { status: "idle", action: null, streaming: "", lastText: null, approval: null };

function base(path: string): string {
  return path.split("/").pop() || path;
}

/** The action in the PO's words. */
export function describe(a: Action): string {
  switch (a.kind) {
    case "command":
      return /\b(test|vitest|jest|pytest|spec)\b/.test(a.command) ? "running tests" : `running ${a.command.split(/\s+/)[0]}`;
    case "edit_file":
      return `editing ${a.path.split(", ").map(base).join(", ")}`;
    case "read_file":
      return `reading ${base(a.path)}`;
    case "search":
      return `searching “${a.query}”`;
    case "other":
      return `using ${a.name}`;
  }
}

function next(bot: BotLive, e: BotEvent): BotLive {
  switch (e.type) {
    case "session_started":
    case "thinking":
      return { ...bot, status: "thinking", action: null };
    case "text_delta":
      return { ...bot, status: "thinking", streaming: bot.streaming + e.text };
    case "text":
      return { ...bot, streaming: "", lastText: e.text };
    case "action_started":
      return { ...bot, status: "working", action: describe(e.action) };
    case "action_finished":
      return { ...bot, action: null, approval: null, status: bot.status === "waiting_for_po" ? "working" : bot.status };
    case "approval_requested":
      return { ...bot, status: "waiting_for_po", action: `asks to ${describe(e.action)}`, approval: { requestId: e.request_id, action: describe(e.action) } };
    case "turn_completed":
      return { ...bot, status: e.ok ? "idle" : "blocked", action: e.ok ? null : e.summary, streaming: "", approval: null };
    case "paused":
      return bot.status === "paused" ? bot : { ...bot, status: "paused", before: bot.status };
    case "resumed":
      return { ...bot, status: bot.before ?? "working", before: undefined };
    case "permission_denied":
    case "warning":
      return bot;
  }
}

/** Apply one envelope. Envelopes from a newer schema are skipped, not guessed at. */
export function reduce(bots: Bots, env: Envelope): Bots {
  if (env.v > BOT_EVENT_VERSION) return bots;
  return { ...bots, [env.bot]: next(bots[env.bot] ?? IDLE, env.event) };
}

export function statuses(bots: Bots): Partial<Record<Role, BotStatus>> {
  return Object.fromEntries(Object.entries(bots).map(([role, b]) => [role, b.status]));
}

/** What the UI says next to a bot: its action, or its status when there is none or it is paused. */
export function statusLabel(live: BotLive | undefined): string {
  if (!live) return STATUS_LABELS.idle;
  return live.status === "paused" ? STATUS_LABELS.paused : (live.action ?? STATUS_LABELS[live.status]);
}
