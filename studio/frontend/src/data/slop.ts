import { invoke } from "../lib/desktop";

export type SlopScope = "branch" | "repository";

export interface SlopRun {
  at_ms: number;
  branch: string;
  scope: SlopScope;
  score: number;
}

export interface SlopStatus {
  branch: string;
  base: string | null;
  version: string | null;
  history: SlopRun[];
}

export interface SlopFinding {
  line: number;
  col: number;
  severity: string;
  rule: string;
  name: string;
  message: string;
  fix: string;
}

export interface SlopReport {
  version: string;
  max_score: number | null;
  passed: boolean;
  summary: { score: number; band: string; files: number; errors: number; warnings: number; by_rule: Record<string, number> };
  files: { file: string; findings: SlopFinding[] }[];
  authors: Record<string, Record<number, string>>;
}

export interface SlopDetail {
  why: string | null;
  guidance: string | null;
  lines: [number, string][];
}

export const slopData = {
  status: () => invoke<SlopStatus>("slop_status"),
  scan: (scope: SlopScope) => invoke<SlopReport>("slop_scan", { scope }),
  detail: (file: string, line: number, rule: string) => invoke<SlopDetail>("slop_detail", { file, line, rule }),
  addGuidance: (rule: string) => invoke<string | null>("slop_add_guidance", { rule }),
};
