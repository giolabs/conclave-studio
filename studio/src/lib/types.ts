// Mirrors the serde types in studio/src-tauri (board.rs, pipeline/mod.rs).

export type Role = "po" | "pm" | "tech_lead" | "backend" | "frontend" | "designer" | "qa";

export type Stage = "idea" | "adr" | "spec" | "tasks" | "code" | "review" | "done";

export const STAGES: Stage[] = ["idea", "adr", "spec", "tasks", "code", "review", "done"];

export interface Handoff {
  from: Role;
  to: Role;
  artifact: string;
  stage: Stage;
  note: string | null;
  at_ms: number;
}

export interface BoardCard {
  id: string;
  title: string;
  stage: Stage;
  holder: Role;
  implementer: Role | null;
  status: string | null;
  grey_zones: number;
  needs_you: boolean;
}

export interface Activity {
  handoff: Handoff;
  title: string;
}

export interface Board {
  cards: BoardCard[];
  activity: Activity[];
}

/** What a bot is doing, shown next to its avatar. Filled by bot runs (SPEC-0004 task 10). */
export type BotStatus = "idle" | "thinking" | "working" | "blocked" | "waiting_for_po";
