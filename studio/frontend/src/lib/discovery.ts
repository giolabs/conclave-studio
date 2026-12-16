import { invoke as call, pickDirectory } from "./desktop";
// The document map and the discovery: what they need from the backend, and sample data for
// the browser preview and the tests.
import { t } from "./i18n";
import type { Runtime } from "./types";

export type Group = "read" | "unread" | "skipped";
export type CheckState = "done" | "partial" | "missing";

export interface MapFile {
  path: string;
  group: Group;
  why: string;
}

export interface MapCheck {
  key: string;
  label: string;
  state: CheckState;
  detail: string;
}

export interface DocMap {
  files: MapFile[];
  layouts: { name: string; found: boolean }[];
  checks: MapCheck[];
  score: number;
  ready: boolean;
}

export type Profile = "technical" | "somewhat" | "not technical";

export interface Brief {
  idea: string;
  kind: string;
  profile: Profile;
  lang: "en" | "es";
  inputs: string[];
}

export interface DiscoveryState {
  phases: { file: string; written: boolean }[];
  tracks: { heading: string; done: boolean }[];
  preview: { path: string; text: string } | null;
  open_questions: number;
  epics: number;
  sprints: number;
  idea: string | null;
  proposed_adrs: string[];
  finished: boolean;
}

export type DiscoveryBlock = "usage" | "monthly_spend" | "context";
export interface RuntimeAvailability {
  runtime: Runtime;
  status: "available" | "blocked" | "unknown" | "missing" | "signed_out";
  reason: DiscoveryBlock | null;
  limits: { window: string; rejected: boolean; resets_at_ms: number | null }[];
}

export type DiscoveryTemplate = "balanced" | "max_quality";
export interface DiscoveryBudget {
  active_ms: number;
  limit_ms: number;
  tokens: number;
  cached: number;
  reported: boolean;
  waiting_for_user: boolean;
  hold: "time" | "tokens" | null;
}

export interface DiscoveryRecovery {
  runtime: Runtime;
  paused: DiscoveryBlock | null;
  has_brief: boolean;
  budget: DiscoveryBudget;
  template: DiscoveryTemplate | null;
  agents: [RuntimeAvailability, RuntimeAvailability];
}

export interface DiscoveryApi {
  /** Every markdown file of the open repository, and whether it says enough to plan. */
  map(): Promise<DocMap>;
  /** The folder new projects go in by default. */
  projectsDir(): Promise<string>;
  /** The native folder picker. Null when the PO cancels. */
  pickFolder(): Promise<string | null>;
  /** Create `parent/name`, with git init when asked. Resolves to its path. */
  createProject(parent: string, name: string, gitInit: boolean): Promise<string>;
  /** Start the PM on the discovery. */
  start(brief: Brief, template?: DiscoveryTemplate): Promise<void>;
  extendTime?(): Promise<void>;
  state(): Promise<DiscoveryState>;
  availability?(): Promise<DiscoveryRecovery>;
  checkAgents?(runtime?: Runtime): Promise<DiscoveryRecovery>;
  recover?(runtime: Runtime, brief?: Brief): Promise<void>;
}

export const desktopDiscovery: DiscoveryApi = {
  map: () => call("doc_map"),
  projectsDir: () => call("projects_dir"),
  pickFolder: () => pickDirectory(t("Where should the project go?")),
  createProject: (parent, name, gitInit) => call("project_create", { parent, name, gitInit }),
  start: (brief, template) => call("discovery_start", { brief, template: template ?? null }),
  extendTime: () => call("discovery_extend"),
  state: () => call("discovery_state"),
  availability: () => call("discovery_availability"),
  checkAgents: (runtime) => call("discovery_check_agents", { runtime: runtime ?? null }),
  recover: (runtime, brief) => call("discovery_resume", { runtime, brief: brief ?? null }),
};

/** The phases after the map, in the order the PM writes their documents. */
export const PHASES = [t("Discovery"), t("MVP"), t("Stack"), t("Model"), t("Rules"), t("Plan")] as const;
export const STEPS = [t("Map"), t("Idea"), ...PHASES, t("Design"), t("Screens")] as const;
/** The steps of the design phase, after the discovery's, as indexes into STEPS. */
export const DESIGN_STEP = PHASES.length + 2;
export const SCREENS_STEP = PHASES.length + 3;

/** Which step of STEPS the discovery is on: the first document not written yet, after Map and Idea. */
export function currentStep(state: DiscoveryState | null): number {
  if (!state) return 1;
  const next = state.phases.findIndex((p) => !p.written);
  return next === -1 ? DESIGN_STEP : next + 2;
}

const KEY = "conclave-studio-discovery:";

/** Whether a discovery runs in this repository, kept across reloads until the PO leaves it. */
export const discoveryMark = {
  get: (path: string) => localStorage.getItem(KEY + path) === "on",
  set: (path: string) => localStorage.setItem(KEY + path, "on"),
  clear: (path: string) => localStorage.removeItem(KEY + path),
};

export const SAMPLE_MAP: DocMap = {
  files: [
    { path: "README.md", group: "read", why: "Context the bots read first" },
    { path: "CLAUDE.md", group: "read", why: "Context the bots read first" },
    { path: "docs/notes/clinics.md", group: "unread", why: "Markdown with no conclave frontmatter" },
    { path: "wiki/booking-flow.md", group: "unread", why: "Outside docs/, no known layout" },
    { path: ".github/pull_request_template.md", group: "skipped", why: "Issue and pull request templates" },
    { path: "CHANGELOG.md", group: "skipped", why: "Not about the product" },
  ],
  layouts: [
    { name: "OpenSpec", found: false },
    { name: "Spec Kit", found: false },
    { name: "GSD", found: false },
    { name: "conclave docs/", found: false },
    { name: "Scrum conclave/", found: false },
    { name: "Product docs", found: false },
  ],
  checks: [
    { key: "product", label: "What the product is", state: "partial", detail: "README.md has 14 words about it" },
    { key: "users", label: "Who it is for", state: "missing", detail: "No users or customers described" },
    { key: "scope", label: "MVP scope", state: "missing", detail: "Nothing says what launch day includes" },
    { key: "tech", label: "Tech decisions", state: "partial", detail: "Node.js, TypeScript found in code, no ADRs" },
    { key: "model", label: "Data model", state: "missing", detail: "No model or entities written down" },
    { key: "plan", label: "Work plan", state: "missing", detail: "No epics, sprints or tasks" },
  ],
  score: 0,
  ready: false,
};

const FILES = ["discovery.md", "mvp-manifesto.md", "tech-stack.md", "model.md", "business-logic.md", "scrum.md"];

/** A discovery that has written `written` documents. */
export function sampleState(written: number): DiscoveryState {
  const finished = written >= FILES.length;
  return {
    phases: FILES.map((f, i) => ({ file: `docs/product/${f}`, written: i < written })),
    tracks: ["Competitors", "Trade-offs", "Grey zones", "Growth", "Must-haves"].map((heading, i) => ({ heading, done: written > 0 || i < 3 })),
    preview: { path: "docs/product/discovery.md", text: "# Discovery: vetbook\n\n## Ideal customer\nClinics with 1 to 5 vets that book by WhatsApp.\n\n## Competitors\n| Vetstoria | no local payments |\n\n## Grey zones\n- [ ] Who pays the card fee?\n" },
    open_questions: 2,
    epics: finished ? 4 : 0,
    sprints: finished ? 6 : 0,
    idea: written > 1 ? "IDEA-0001" : null,
    proposed_adrs: written > 2 ? ["ADR-0001", "ADR-0002"] : [],
    finished,
  };
}

/** The map and the discovery on sample data. Each call to `state` moves the discovery on by one document. */
export function sampleDiscovery(map: DocMap = SAMPLE_MAP): DiscoveryApi {
  let written = 0;
  let started = false;
  return {
    map: async () => map,
    projectsDir: async () => "~/Code",
    pickFolder: async () => "~/Code",
    createProject: async (parent, name) => `${parent}/${name}`,
    start: async () => {
      started = true;
    },
    state: async () => sampleState(started ? Math.min(written++, FILES.length) : 0),
  };
}
