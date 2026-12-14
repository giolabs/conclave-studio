import { invoke } from "../lib/desktop";

export type Layer = "presentation" | "application" | "domain" | "infrastructure";

export interface ArchitectureFile {
  path: string;
  layer: Layer | null;
  change: "current" | "added" | "modified";
  tasks: string[];
}

export interface ArchitectureConflict {
  adr: string;
  rule: string;
  description: string;
}

export interface ArchitectureEdge {
  from: string;
  to: string;
  tasks: string[];
  conflicts: ArchitectureConflict[];
}

export interface Diagram {
  files: ArchitectureFile[];
  edges: ArchitectureEdge[];
  mermaid: string;
}

export interface ArchitectureScenario {
  title: string;
  body: string;
  tasks: string[];
}

export interface RepositoryEvidence {
  nest_dependency: string | null;
  typescript_config: boolean;
  typescript_strict: boolean;
  nest_config: boolean;
  imports: { layer: Layer; file: string; target: string; reference: string }[];
  rules: ArchitectureConflict[];
}

export interface ArchitecturePreview {
  branch: string | null;
  analysis: RepositoryEvidence | null;
  current: Diagram | null;
  proposed: Diagram | null;
  declaration_error: string | null;
  declaration_task: string | null;
  declaration_source: string | null;
  diagnostics: string[];
  unresolved: { file: string; import: string }[];
  tasks: { id: string; title: string }[];
  scenarios: ArchitectureScenario[];
}

export interface ArchitectureReviewTarget {
  spec: string;
  from: string;
  to: string;
  adr: string;
  rule: string;
}

export const architectureData = {
  preview: (id: string) => invoke<ArchitecturePreview>("architecture_preview", { id }),
  requestChanges: (target: ArchitectureReviewTarget, note: string) => invoke<void>("architecture_request_changes", { target, note }),
  proposeRevision: (target: ArchitectureReviewTarget) => invoke<string>("architecture_propose_revision", { target }),
  attach: (id: string) => invoke<void>("architecture_attach", { id }),
};
