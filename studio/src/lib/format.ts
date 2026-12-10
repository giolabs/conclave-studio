import type { Activity, BotStatus, Role, Stage } from "./types";

interface RoleInfo {
  initials: string;
  name: string;
  /** CSS variable with the badge color. */
  color: string;
}

export const ROLES: Record<Role, RoleInfo> = {
  po: { initials: "PO", name: "You", color: "var(--role-po)" },
  pm: { initials: "PM", name: "PM bot", color: "var(--role-pm)" },
  tech_lead: { initials: "TL", name: "Tech Lead bot", color: "var(--role-tl)" },
  backend: { initials: "BE", name: "Backend bot", color: "var(--role-be)" },
  frontend: { initials: "FE", name: "Frontend bot", color: "var(--role-fe)" },
  designer: { initials: "DS", name: "Designer bot", color: "var(--role-ds)" },
  qa: { initials: "QA", name: "QA bot", color: "var(--role-qa)" },
};

export const TEAM: Role[] = ["po", "pm", "tech_lead", "backend", "frontend", "designer", "qa"];

export const STAGE_LABELS: Record<Stage, string> = {
  idea: "Idea",
  adr: "ADR",
  spec: "Spec",
  tasks: "Tasks",
  code: "Code",
  review: "Review",
  done: "Done",
};

export const STATUS_LABELS: Record<BotStatus, string> = {
  idle: "Idle",
  thinking: "Thinking",
  working: "Working",
  paused: "Paused",
  blocked: "Blocked",
  waiting_for_po: "Waiting for PO",
};

/** The feed line for a handoff, from the sender's point of view. */
export function activityVerb({ handoff: h }: Activity): string {
  if (h.from === "po" && h.note) return `requested changes: ${h.note}`;
  if (h.stage === "done") return h.from === "po" ? "approved it" : "finished it";
  if (h.to === "po") return "handed it to you";
  return `handed it to the ${ROLES[h.to].name}`;
}

/** "now", "4m", "2h", "3d" between `then` and `now` (milliseconds). */
export function ago(then: number, now: number): string {
  const s = Math.max(0, Math.round((now - then) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** The bots that take a task and write code in their own worktree (BR-4). */
export const CODERS: Role[] = ["backend", "frontend", "designer"];
