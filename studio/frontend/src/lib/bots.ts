// Live bot state from the `BotEvent` stream (R-0003-4). The UI never knows which runtime
// produced an event: it reads the same envelope for Claude Code and Codex.
import { STATUS_LABELS } from "./format";
import { t } from "./i18n";
import type { BotStatus, NextAction, Role } from "./types";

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
  | { type: "question_asked"; request_id: string; questions: BotQuestion[] }
  | { type: "request_resolved"; request_id: string }
  | { type: "permission_denied"; tool: string; detail: string }
  | { type: "next_actions"; actions: NextAction[] }
  | { type: "turn_completed"; ok: boolean; summary: string; duration_ms: number | null; cost_usd: number | null }
  | { type: "context_usage"; used_tokens: number | null; window_tokens: number | null }
  | { type: "plan_usage"; window: string; used_percent: number | null; resets_at_ms: number | null; status: LimitStatus }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "warning"; message: string };

/** Must match BOT_EVENT_VERSION in studio/backend/src/event.rs. */
export const BOT_EVENT_VERSION = 7;

/** One question a bot asks the PO, with the options it offers. */
export interface BotQuestion {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
}

export interface Envelope {
  v: number;
  bot: Role;
  event: BotEvent;
}

export type LimitStatus = "allowed" | "warning" | "rejected";

/** Where the account stands against one limit of its plan. */
export interface PlanLimit {
  /** 0 to 100, or null when the runtime only says the limit is not reached. */
  percent: number | null;
  resetsAt: number | null;
  status: LimitStatus;
}

/** Plan limits by window: `five_hour`, `seven_day` or the runtime's own name. */
export type Plan = Record<string, PlanLimit>;

export interface ContextUse {
  /** Tokens the conversation occupies now. */
  used: number | null;
  /** The model's context window. Claude Code reports it when a turn ends. */
  window: number | null;
}

export interface ToolApproval {
  requestId: string;
  action: string;
  details: Action;
  reason: string | null;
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
  approval: ToolApproval | null;
  /** Questions the bot waits for the PO to answer, in the Decision inbox. */
  question?: { requestId: string; questions: BotQuestion[] } | null;
  queuedQuestions?: NonNullable<BotLive["question"]>[];
  /** How full the run's context window is. Either number can be unknown for a while. */
  context?: ContextUse;
  /** The plan limits of the account this bot's runtime is signed in with, as last reported. */
  plan?: Plan;
  /** While paused: the status to go back to on resume. */
  before?: BotStatus;
  /** The runtime's conversation id, kept so a cut-off run can be continued. */
  sessionId?: string | null;
  /** The next steps the bot proposed through the `next` tool when its last turn ended. */
  next?: NextAction[] | null;
}

export type Bots = Partial<Record<Role, BotLive>>;

export function isBotBusy(live?: BotLive): boolean {
  return live?.status === "thinking" || live?.status === "working" || live?.status === "waiting_for_po" || live?.status === "paused";
}

const IDLE: BotLive = { status: "idle", action: null, streaming: "", lastText: null, approval: null };

function base(path: string): string {
  return path.split("/").pop() || path;
}

/** The action in the PO's words. */
export function describe(a: Action): string {
  switch (a.kind) {
    case "command":
      return /\b(test|vitest|jest|pytest|spec)\b/.test(a.command) ? t("running tests") : t("running {0}", a.command.split(/\s+/)[0]);
    case "edit_file":
      return t("editing {0}", a.path.split(", ").map(base).join(", "));
    case "read_file":
      return t("reading {0}", base(a.path));
    case "search":
      return t("searching “{0}”", a.query);
    case "other":
      return t("using {0}", a.name);
  }
}

/** Name the permission by tool category. Command contents are shown separately. */
export function permissionLabel(action: Action): string {
  switch (action.kind) {
    case "command": return t("Run a shell command");
    case "edit_file": return t("Edit files");
    case "read_file": return t("Read a file");
    case "search": return t("Search");
    case "other": return t("Use {0}", action.name);
  }
}

function next(bot: BotLive, e: BotEvent, version: number): BotLive {
  const waiting = version >= 7 && Boolean(bot.question || bot.approval);
  switch (e.type) {
    case "session_started":
      // A new session starts with an empty context; the window is the model's and stays.
      return { ...bot, status: "thinking", action: null, question: null, queuedQuestions: [], approval: null, next: null, sessionId: e.session_id || bot.sessionId, context: bot.context ? { used: null, window: bot.context.window } : undefined };
    case "thinking":
      return waiting ? bot : { ...bot, status: "thinking", action: null };
    case "plan_usage":
      return { ...bot, plan: { ...bot.plan, [e.window]: { percent: e.used_percent, resetsAt: e.resets_at_ms, status: e.status } } };
    case "context_usage":
      return { ...bot, context: { used: e.used_tokens ?? bot.context?.used ?? null, window: e.window_tokens ?? bot.context?.window ?? null } };
    case "text_delta":
      return { ...bot, status: waiting ? bot.status : "thinking", streaming: bot.streaming + e.text };
    case "text":
      return { ...bot, streaming: "", lastText: e.text };
    case "action_started":
      return waiting ? bot : { ...bot, status: "working", action: describe(e.action) };
    case "action_finished":
      if (waiting) return bot;
      return { ...bot, action: null, approval: null, question: null, status: bot.status === "waiting_for_po" ? "working" : bot.status };
    case "approval_requested": {
      const action = permissionLabel(e.action);
      return { ...bot, status: "waiting_for_po", action: t("asks to {0}", action),
        approval: { requestId: e.request_id, action, details: e.action, reason: e.reason } };
    }
    case "question_asked": {
      const question = { requestId: e.request_id, questions: e.questions };
      if (version >= 7 && bot.question && bot.question.requestId !== question.requestId) {
        if (bot.queuedQuestions?.some((queued) => queued.requestId === question.requestId)) return bot;
        return { ...bot, queuedQuestions: [...(bot.queuedQuestions ?? []), question] };
      }
      return { ...bot, status: "waiting_for_po", action: t("asks you a question"), question };
    }
    case "request_resolved": {
      const approval = bot.approval?.requestId === e.request_id ? null : bot.approval;
      const queued = bot.queuedQuestions ?? [];
      const current = bot.question?.requestId === e.request_id;
      const question = current ? queued[0] ?? null : bot.question;
      const queuedQuestions = current ? queued.slice(1) : queued.filter((item) => item.requestId !== e.request_id);
      if (approval === bot.approval && question === bot.question && queuedQuestions.length === queued.length) return bot;
      return { ...bot, approval, question, queuedQuestions, status: approval || question ? "waiting_for_po" : "working", action: null };
    }
    case "next_actions":
      return { ...bot, next: e.actions };
    case "turn_completed":
      return { ...bot, status: e.ok ? "idle" : "blocked", action: e.ok ? null : t(e.summary), streaming: "", approval: null, question: null, queuedQuestions: [] };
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
  return { ...bots, [env.bot]: next(bots[env.bot] ?? IDLE, env.event, env.v) };
}

export function statuses(bots: Bots): Partial<Record<Role, BotStatus>> {
  return Object.fromEntries(Object.entries(bots).map(([role, b]) => [role, b.status]));
}

/** What the UI says next to a bot: its action, or its status when there is none or it is paused. */
export function statusLabel(live: BotLive | undefined): string {
  if (!live) return STATUS_LABELS.idle;
  return live.status === "paused" ? STATUS_LABELS.paused : (live.action ?? STATUS_LABELS[live.status]);
}

/** 21450 → "21k", 1200000 → "1.2M". */
export function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

/** How full the window is, 0 to 1, or null while either number is unknown. */
export function fullness(c: ContextUse | undefined): number | null {
  if (!c || c.used === null || !c.window) return null;
  return Math.min(1, c.used / c.window);
}
