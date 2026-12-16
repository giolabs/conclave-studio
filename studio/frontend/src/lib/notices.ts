// Notifications: what the PO hears about without watching a screen. Only what needs the PO or
// ends a run makes one; handoffs between bots, tool calls and text stay in the feeds.
// Toasts float in the window, the bell keeps the history, and macOS shows the ones that arrive
// while Studio is in the background ("Notifications · Center" frames of conclave-studio.pen).
import { type Bots, type Envelope, permissionLabel } from "./bots";
import { ROLES } from "./format";
import { t } from "./i18n";
import type { Target } from "./nextSteps";
import type { Activity, BoardCard, Role } from "./types";

export type NoticeKind = "needs_you" | "finished" | "error";

export interface Notice {
  id: string;
  kind: NoticeKind;
  from: Role;
  title: string;
  body: string;
  target: Target;
  at: number;
  read: boolean;
  /** The live request that the notification opens in the Decision inbox. */
  approval?: { requestId: string; sessionId?: string | null };
  /** What the notice waits on: a bot's request or a document. Gone once the PO handled it. */
  pending?: { request: string } | { card: string };
}

/** How long a toast that needs nothing from the PO stays. */
export const TOAST_MS = 8000;
/** How many notices a repository keeps. */
export const KEEP = 50;

/** The first line of a bot's text, short enough for a notification. */
export function firstLine(text: string): string {
  const line = text.split("\n").map((l) => l.replace(/^[#>*\-\s✓]+/, "").trim()).find(Boolean) ?? "";
  return line.length > 140 ? `${line.slice(0, 139)}…` : line;
}

/** The notice one live event makes, or null for the events that make none. */
export function noticeFor(bots: Bots, env: Envelope, at: number): Notice | null {
  const e = env.event;
  const who = ROLES[env.bot].name;
  const base = { from: env.bot, at, read: false };
  switch (e.type) {
    case "approval_requested":
      return { ...base, id: `approval:${env.bot}:${bots[env.bot]?.sessionId ?? ""}:${e.request_id}`, kind: "needs_you", title: t("The {0} needs your OK", who), body: t("Asks to {0}", permissionLabel(e.action)), target: { screen: "inbox" }, approval: { requestId: e.request_id, sessionId: bots[env.bot]?.sessionId }, pending: { request: e.request_id } };
    case "question_asked":
      return { ...base, id: `question:${e.request_id}`, kind: "needs_you", title: t("The {0} asks you", who), body: e.questions[0]?.question ?? "", target: { screen: "inbox" }, pending: { request: e.request_id } };
    case "turn_completed": {
      const said = firstLine(bots[env.bot]?.lastText ?? e.summary);
      if (!e.ok) return { ...base, id: `turn:${env.bot}:${at}`, kind: "error", title: t("The {0} stopped with an error", who), body: t(e.summary), target: { bot: env.bot } };
      return { ...base, id: `turn:${env.bot}:${at}`, kind: "finished", title: t("The {0} finished", who), body: said, target: { bot: env.bot } };
    }
    default:
      return null;
  }
}

/** Documents that started to wait for the PO since the last board. */
export function cardNotices(before: BoardCard[], after: BoardCard[], activity: Activity[], at: number): Notice[] {
  const waited = new Set(before.filter((c) => c.needs_you).map((c) => c.id));
  const author = (id: string) => activity.find((a) => a.handoff.artifact === id && a.handoff.to === "po")?.handoff.from ?? "po";
  const fresh = after.filter((c) => c.needs_you && c.status !== null && !waited.has(c.id));
  // Many at once (a conversion, a pull): one notice that opens the inbox.
  if (fresh.length > MANY) {
    return [{ id: `cards:${at}`, kind: "needs_you", from: "po", title: t("{0} documents wait for you", fresh.length), body: fresh.map((c) => c.id).join(", "), target: { screen: "inbox" }, at, read: false, pending: { card: fresh[0].id } }];
  }
  return fresh.map((c) => ({ id: `card:${c.id}:${at}`, kind: "needs_you" as const, from: author(c.id), title: t("{0} is ready for you", c.id), body: c.title, target: { document: c.id }, at, read: false, pending: { card: c.id } }));
}

/** More new documents than this at once make a single notice. */
const MANY = 3;

/** Whether what the notice waits on still waits. */
export function stillPending(n: Notice, bots: Bots, cards: BoardCard[]): boolean {
  if (!n.pending) return false;
  if ("card" in n.pending) {
    const id = n.pending.card;
    return cards.some((c) => c.id === id && c.needs_you);
  }
  const request = n.pending.request;
  const live = bots[n.from];
  return n.approval
    ? live?.approval?.requestId === request && (!n.approval.sessionId || live.sessionId === n.approval.sessionId)
    : live?.question?.requestId === request;
}

/** The toasts to show now: pending ones until handled, the rest for a few seconds. */
export function toasts(notices: Notice[], dismissed: ReadonlySet<string>, bots: Bots, cards: BoardCard[], now: number): Notice[] {
  return notices
    .filter((n) => !dismissed.has(n.id) && !n.read)
    .filter((n) => (n.kind === "needs_you" ? stillPending(n, bots, cards) : now - n.at < TOAST_MS))
    .slice(0, 3);
}
