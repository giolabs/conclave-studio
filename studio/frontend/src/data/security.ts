import { invoke } from "../lib/desktop";

export type SecurityScope = "full" | "branch";
export type Severity = "critical" | "high" | "medium" | "low";
export type Verdict = "confirmed" | "needs_review" | "unchecked" | "refuted";

export interface SecurityFinding {
  id: string | null;
  title: string;
  severity: Severity;
  verdict: Verdict;
  file: string;
  line: number;
  missing_control: string;
  impact: string;
  fix: string;
}

export interface SecurityReport {
  branch: string;
  imported_at_ms: number;
  model: string | null;
  commit: string | null;
  units: number | null;
  gaps: number;
  partial: boolean;
  omitted: number;
  findings: SecurityFinding[];
}

export interface SecurityWorkspace {
  branch: string;
  head: string | null;
  full: SecurityReport | null;
  branch_report: SecurityReport | null;
  threat_error: string | null;
  threat_model: { path: string; markdown: string } | null;
}

export const securityData = {
  workspace: () => invoke<SecurityWorkspace>("security_workspace"),
  import: (scope: SecurityScope, raw: string, checkout: string) => invoke<SecurityReport>("security_import", { scope, raw, checkout }),
};
