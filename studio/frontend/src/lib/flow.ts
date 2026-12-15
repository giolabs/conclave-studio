// Where a handoff stands, for the Handoff flow screen: the colors of its edge, its row in
// the log and the legend all come from here.
import type { Bots } from "./bots";
import type { Activity, Role } from "./types";
import { t } from "./i18n";

export type HandoffState = "active" | "needs_po" | "blocked" | "accepted" | "queued";

export const STATE_LABELS: Record<HandoffState, string> = {
  active: t("Active"),
  needs_po: t("Waiting for PO"),
  blocked: t("Blocked"),
  accepted: t("Accepted"),
  queued: t("Queued"),
};

/** The states the map's legend explains. */
export const LEGEND_STATES: HandoffState[] = ["active", "needs_po", "blocked", "accepted", "queued"];

export const STATE_COLORS: Record<HandoffState, string> = {
  active: "var(--st-blue)",
  needs_po: "var(--st-needs-po)",
  blocked: "var(--st-red)",
  accepted: "var(--st-green)",
  queued: "var(--border-strong)",
};

/** `activity` is newest first, so the first entry of an artifact is where it is now. */
function isCurrent(a: Activity, activity: Activity[]): boolean {
  return activity.find((x) => x.handoff.artifact === a.handoff.artifact) === a;
}

export function handoffState(a: Activity, activity: Activity[], bots: Bots): HandoffState {
  const h = a.handoff;
  if (h.stage === "done") return "accepted";
  if (!isCurrent(a, activity)) return "queued";
  if (h.to === "po") return "needs_po";
  return bots[h.to]?.status === "blocked" ? "blocked" : "active";
}

export function handoffKey(a: Activity): string {
  return `${a.handoff.artifact}-${a.handoff.at_ms}`;
}

/** A stretch of time a bot spent on something it received. */
export interface Span {
  role: Role;
  from: number;
  to: number;
  /** Still going: the bot is working on it now. */
  live: boolean;
}

const busy = (status: string | undefined) => status === "thinking" || status === "working" || status === "waiting_for_po";

/**
 * When each bot worked, read from the handoffs: from the moment something reached it until it
 * handed something on, or until now while it is still busy. The PO has no spans.
 */
export function workSpans(activity: Activity[], bots: Bots, now: number): Span[] {
  const oldestFirst = [...activity].reverse();
  const open = new Map<Role, number>();
  const spans: Span[] = [];
  for (const { handoff: h } of oldestFirst) {
    const started = open.get(h.from);
    if (started !== undefined) {
      spans.push({ role: h.from, from: started, to: h.at_ms, live: false });
      open.delete(h.from);
    }
    if (h.to !== "po" && h.stage !== "done") open.set(h.to, h.at_ms);
  }
  for (const [role, from] of open) {
    if (busy(bots[role]?.status)) spans.push({ role, from, to: now, live: true });
  }
  return spans;
}

/** Who the feed shows: everything, handoffs between bots, or what waits for the PO. */
export type FeedFilter = "all" | "bots" | "you";

export function isBetweenBots(a: Activity): boolean {
  return a.handoff.from !== "po" && a.handoff.to !== "po";
}
