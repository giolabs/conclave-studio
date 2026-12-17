// Mirrors the serde types in studio/backend (board.rs, pipeline/mod.rs).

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
  /** The task's area, from an `[api]` tag in the spec (ADR-0005). */
  area?: string | null;
  /** The command that starts a story of the repo's own Scrum plugin: `/conclave-dev FS-005`. */
  command?: string | null;
}

export interface Activity {
  handoff: Handoff;
  title: string;
}

export interface Board {
  /** False when the repo has no conclave config: the app offers to set it up. */
  initialized: boolean;
  cards: BoardCard[];
  activity: Activity[];
  start_block?: "first_commit";
}

/** What a bot is doing, shown next to its avatar. Filled by bot runs (SPEC-0004 task 10). */
export type BotStatus = "idle" | "thinking" | "working" | "paused" | "blocked" | "waiting_for_po";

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

/** One line of "If you accept": what accepting a document changes. */
export interface Impact {
  id: string;
  effect: "status" | "unblocks" | "replaces" | "warning";
  note: string;
}

export interface InboxItem {
  card: BoardCard;
  task?: { spec_id: string; spec_title: string | null; verify: string | null; proposal?: { role: Role; reason: string } };
  author: Role;
  questions: Question[];
  errors: string[];
  verify: string[];
  since_ms: number | null;
  impact: Impact[];
  /** [sections without grey zones, sections]. */
  sections: [number, number];
  /** Grey zones that are not questions: assumptions marked [?] and an empty `applies_to`. */
  unresolved: Unresolved[];
  review?: GreyReview;
}

/** A grey zone the PO resolves by writing what the document should say. */
export interface GreyReview {
  outcome: "running" | "complete" | "failed";
  started_at: number;
  finished_at: number | null;
  patch: string;
  truncated: boolean;
  error: string | null;
}

export interface Unresolved {
  /** 1-based line in the file; 0 for a frontmatter key that is not there yet. */
  line: number;
  /** The frontmatter key (`applies_to`), or null for a line of the body. */
  field: string | null;
  /** What it says now, without its [?] markers. */
  text: string;
  section?: string;
}

export type Kind = "idea" | "adr" | "spec" | "sprint";

export interface Version {
  commit: string;
  date: string;
  subject: string;
}

export interface DocumentView {
  id: string;
  /** Null for a document another tool owns (the Scrum plugin's ADRs and stories). */
  kind: Kind | null;
  /** Who owns a document Studio only shows: nothing in it is accepted or answered here. */
  /** Who owns a document Studio shows read-only: the Scrum plugin, or another tool or archive. */
  owner: "scrum" | "other" | null;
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
  impact: Impact[];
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

export type Runtime = "claude" | "codex";

/** A bot's definition from `.conclave/team/<role>.md` (or the built-in default). */
export interface BotDef {
  role: Role;
  description: string;
  runtime: Runtime;
  model: string | null;
  /** low, medium, high, xhigh or max; null uses the runtime's default. */
  effort: string | null;
  tools: string[];
  /** Action kinds the bot takes, optionally per area: `implement:api` (ADR-0005). */
  handles: string[];
  /** Globs of repo paths the bot owns. */
  owns: string[];
  instructions: string;
  path: string;
  customized: boolean;
}

/** The closed catalog of next actions (ADR-0005, `route.rs`). */
export type ActionKind =
  | "capture_idea"
  | "plan_sprint"
  | "close_sprint"
  | "write_adr"
  | "revise_adr"
  | "write_spec"
  | "split_tasks"
  | "implement"
  | "design"
  | "review"
  | "verify"
  | "accept"
  | "request_changes"
  | "answer"
  | "unknown";

/** One next step as the Studio core types it. */
export interface NextAction {
  kind: ActionKind;
  artifact: string | null;
  area: string | null;
  paths: string[];
  command: string | null;
  why: string | null;
  from: Role | null;
}

/** Who runs a next action, as `route::route` decided it. */
export type Runner =
  | { type: "bot"; role: Role; worktree: string | null }
  | { type: "po"; document: string | null }
  | { type: "choose"; candidates: { role: Role; reason: string }[] };

export type RouteRule = "po_only" | "state_machine" | "implementer" | "area" | "owns" | "capability" | "saved" | "po_picks";

export interface Route {
  runner: Runner;
  rule: RouteRule;
  reason: string;
}

/** A next action with its route. */
export interface Planned {
  action: NextAction;
  route: Route;
}

/** What a bot proposed: a typed action through the `next` tool, or a command from its reply. */
export interface Proposal {
  from: Role;
  action?: NextAction;
  command?: string;
}

/** Whether a runtime's CLI is installed and signed in (the setup screen). */
export interface RuntimeCheck {
  runtime: Runtime;
  installed: boolean;
  version: string | null;
  logged_in: boolean;
  detail: string | null;
  fix: string | null;
}

/** A coding bot's worktree for one task (R-0003-7). */
export interface Worktree {
  role: Role;
  task: string;
  branch: string;
  path: string;
}

/** One row of the Documents list; sprints also carry dates and the specs they name. */
export interface DocRow {
  id: string;
  kind: Kind;
  path: string;
  title: string;
  status: string;
  version: string | null;
  grey_zones: number;
  rules: number;
  verify: number;
  goal?: string | null;
  start: string | null;
  end: string | null;
  specs: string[];
}

/** A full-text search result. Plain markdown (README, notes) has no id or kind. */
export interface SearchHit {
  id: string | null;
  kind: Kind | null;
  path: string;
  title: string;
  status: string | null;
  snippet: string;
}

/** A repository opened before. `exists` is false when its folder is gone. */
export interface Project {
  path: string;
  name: string;
  exists: boolean;
}

/** The open repository and its board. */
export interface Opened {
  path: string;
  board: Board;
}

/** A command line tool the team relies on next to the runtimes (git, gh). */
export interface ToolCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/** What the first-project step shows about a folder before anything is written to it. */
export interface RepoInfo {
  path: string;
  name: string;
  is_git: boolean;
  branch: string | null;
  stack: string[];
  /** none | openspec | spec-kit | gsd | multiple */
  framework: string;
  initialized: boolean;
  /** Agent harness files found: CLAUDE.md, AGENTS.md, .claude/rules/*.md ... */
  harness: string[];
}

/** The answers written to the conclave config. Fields left out keep what `conclave init --yes` picks. */
export interface InitOptions {
  lang: string;
  framework: string;
  team_mode: string;
  idea_dir?: string;
  adr_dir?: string;
  spec_dir?: string;
  sprint_dir?: string;
  idea_prefix?: string;
  adr_prefix?: string;
  spec_prefix?: string;
  sprint_prefix?: string;
  sources?: string[];
}

/** `.conclave/config.toml` as conclave writes it. */
export interface ConclaveConfig {
  version: number;
  lang: string;
  team_mode: string;
  framework: string;
  idea_dir: string;
  adr_dir: string;
  spec_dir: string;
  sprint_dir: string;
  idea_prefix: string;
  adr_prefix: string;
  spec_prefix: string;
  sprint_prefix: string;
  sources: string[];
  stack: string[];
}

/** A document folder before setup: whether it is there, and how many markdown files it has. */
export interface FolderPreview {
  path: string;
  exists: boolean;
  files: number;
}

/** What setting up with some answers would write. Nothing is written to get it. */
export interface InitPreview {
  config: ConclaveConfig;
  toml: string;
  folders: FolderPreview[];
}

/** Whether the first-launch screens were finished, and what an earlier install remembered. */
export interface OnboardingState {
  done: boolean;
  version: string;
  previous: Project[];
}

export type RequirementStatus = "ready" | "outdated" | "missing" | "incomplete" | "optional";
export type RequirementAction = "install" | "update" | "sign_in" | "review" | "setup" | "add_to_path";

/** One row of the requirements screen: a tool on this Mac or a piece of the open repository. */
export interface Requirement {
  id: string;
  scope: "mac" | "project";
  name: string;
  detail: string;
  status: RequirementStatus;
  pill: string;
  action: RequirementAction | null;
}

/** One way to install or update a tool, with the exact command Studio would run. */
export interface InstallMethod {
  id: string;
  title: string;
  note: string;
  recommended: boolean;
  command: string;
  source: string;
  run_label: string;
}

export interface InstallPlan {
  tool: string;
  title: string;
  summary: string;
  update: boolean;
  methods: InstallMethod[];
}

/** A file a repair would write. `before` is null for a new file. */
export interface FileChange {
  path: string;
  before: string | null;
  after: string;
}

export interface RepairChange {
  id: string;
  title: string;
  files: FileChange[];
}
