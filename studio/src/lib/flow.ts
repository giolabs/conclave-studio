// Where a handoff stands, for the Handoff flow screen: the colors of its edge, its row in
// the log and the legend all come from here.
import type { Bots } from "./bots";
import type { Activity } from "./types";
import type { Tone } from "../components/ui";
import { t } from "./i18n";

export type HandoffState = "active" | "needs_po" | "blocked" | "accepted" | "queued";

export const STATE_LABELS: Record<HandoffState, string> = {
  active: t("Active"),
  needs_po: t("Waiting for PO"),
  blocked: t("Blocked"),
  accepted: t("Accepted"),
  queued: t("Queued"),
};

export const STATE_COLORS: Record<HandoffState, string> = {
  active: "var(--st-blue)",
  needs_po: "var(--st-needs-po)",
  blocked: "var(--st-red)",
  accepted: "var(--st-green)",
  queued: "var(--border-strong)",
};

export const STATE_TONES: Record<HandoffState, Tone> = {
  active: "busy",
  needs_po: "needs-po",
  blocked: "bad",
  accepted: "ok",
  queued: "idle",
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

/** A past handoff reads as "Passed on" in the log; only edges call it queued. */
export function logLabel(state: HandoffState): string {
  return state === "queued" ? t("Passed on") : state === "needs_po" ? t("Waiting for you") : STATE_LABELS[state];
}

export function handoffKey(a: Activity): string {
  return `${a.handoff.artifact}-${a.handoff.at_ms}`;
}
