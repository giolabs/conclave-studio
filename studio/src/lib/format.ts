import type { Activity, BotStatus, Role, Stage } from "./types";
import { t } from "./i18n";

interface RoleInfo {
  initials: string;
  name: string;
  /** The role without "bot", where room is short: "Tech Lead". */
  short: string;
  /** CSS variable with the badge color. */
  color: string;
}

export const ROLES: Record<Role, RoleInfo> = {
  po: { initials: "PO", name: t("You"), short: t("You"), color: "var(--role-po)" },
  pm: { initials: "PM", name: t("PM bot"), short: t("PM"), color: "var(--role-pm)" },
  tech_lead: { initials: "TL", name: t("Tech Lead bot"), short: t("Tech Lead"), color: "var(--role-tl)" },
  backend: { initials: "BE", name: t("Backend bot"), short: t("Backend"), color: "var(--role-be)" },
  frontend: { initials: "FE", name: t("Frontend bot"), short: t("Frontend"), color: "var(--role-fe)" },
  designer: { initials: "DS", name: t("Designer bot"), short: t("Designer"), color: "var(--role-ds)" },
  qa: { initials: "QA", name: t("QA bot"), short: t("QA"), color: "var(--role-qa)" },
};

export const TEAM: Role[] = ["po", "pm", "tech_lead", "backend", "frontend", "designer", "qa"];

export const STAGE_LABELS: Record<Stage, string> = {
  idea: t("Idea"),
  adr: "ADR",
  spec: t("Spec"),
  tasks: t("Tasks"),
  code: t("Code"),
  review: t("Review"),
  done: t("Done"),
};

export const STATUS_LABELS: Record<BotStatus, string> = {
  idle: t("Idle"),
  thinking: t("Thinking"),
  working: t("Working"),
  paused: t("Paused"),
  blocked: t("Blocked"),
  waiting_for_po: t("Waiting for PO"),
};

/** The feed line for a handoff, from the sender's point of view. */
export function activityVerb({ handoff: h }: Activity): string {
  if (h.from === "po" && h.note) return t("requested changes: {0}", h.note);
  if (h.stage === "done") return h.from === "po" ? t("approved it") : t("finished it");
  if (h.to === "po") return t("handed it to you");
  return t("handed it to the {0}", ROLES[h.to].name);
}

/** "now", "4m", "2h", "3d" between `then` and `now` (milliseconds). */
export function ago(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return t("now");
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** The bots that take a task and write code in their own worktree (BR-4). */
export const CODERS: Role[] = ["backend", "frontend", "designer"];

// A document's status as its file writes it, by the words the app shows for it.
const STATUS_NAMES: Record<string, string> = {
  draft: t("draft"),
  ready: t("ready"),
  dropped: t("dropped"),
  proposed: t("proposed"),
  accepted: t("accepted"),
  superseded: t("superseded"),
  rejected: t("rejected"),
  done: t("done"),
  planned: t("planned"),
  active: t("active"),
  closed: t("closed"),
};

/** A document status in the app's language, with the capital the status came with. A status conclave does not know stays as it is. */
export function statusName(status: string): string {
  const name = STATUS_NAMES[status.toLowerCase()];
  if (!name) return status;
  return status[0] === status[0].toUpperCase() ? name[0].toUpperCase() + name.slice(1) : name;
}
