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

export interface Opt {
  key: string;
  text: string;
  recommended: boolean;
}

export interface Question {
  line: number;
  text: string;
  options: Opt[];
}

export interface InboxItem {
  card: BoardCard;
  author: Role;
  questions: Question[];
  errors: string[];
  verify: string[];
  since_ms: number | null;
}

export type Kind = "idea" | "adr" | "spec" | "sprint";

export interface Version {
  commit: string;
  date: string;
  subject: string;
}

export interface DocumentView {
  id: string;
  kind: Kind;
  path: string;
  title: string;
  status: string;
  steps: string[];
  version: string | null;
  source: string;
  body: string;
  questions: Question[];
  verify: string[];
  errors: string[];
  grey_zones: number;
  versions: Version[];
}

export interface Outcome {
  id: string | null;
  path: string;
  command: string;
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
}
