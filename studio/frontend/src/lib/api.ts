import { invoke as call } from "./desktop";
// What the inbox and document screens need from the backend. `desktopApi` calls the Rust
// commands; tests and the browser preview pass their own implementation.
import { createContext, useContext } from "react";
import type { Asked } from "./history";
import type { CodexModel, ModelsView, Template, TeamModels } from "./models";
import type { BotDef, DocRow, DocumentView, InboxItem, NextAction, Outcome, Planned, Proposal, Role, Runtime, RuntimeCheck, SearchHit, Worktree } from "./types";

export interface Api {
  inbox(): Promise<InboxItem[]>;
  document(id: string): Promise<DocumentView>;
  diff(path: string, commit: string): Promise<string>;
  /** Every document of the repo with a kind and an id. */
  documents(): Promise<DocRow[]>;
  /** Full-text search over the repo's markdown, best match first. */
  search(query: string): Promise<SearchHit[]>;
  answer(id: string, line: number, key: string, note: string | null): Promise<void>;
  /** Answer a grey zone that came without options in the PO's own words. */
  answerInWords(id: string, line: number, words: string): Promise<void>;
  /** Rewrite an assumption marked [?], or fill an empty `applies_to` (comma-separated globs). */
  resolveGreyZone(id: string, line: number, field: string | null, text: string): Promise<void>;
  fillGreyZones?(id: string, prompt: string, label: string): Promise<void>;
  requestChanges(id: string, note: string): Promise<void>;
  runCheck(id: string): Promise<Outcome[]>;
  /** Shows the native confirmation in the backend. Resolves to the new status, or null when cancelled. */
  accept(id: string): Promise<string | null>;
  team(): Promise<BotDef[]>;
  saveBot(def: BotDef): Promise<BotDef>;
  /** Each bot's model and effort, the team-wide choices and what the usage guard does now. */
  teamModels(): Promise<ModelsView>;
  /** Put every bot on a template. */
  applyTemplate(template: Template): Promise<ModelsView>;
  /** Save the one-model switch and the usage guard. */
  saveTeamModels(settings: TeamModels): Promise<ModelsView>;
  /** Keep full models until the plan limit that made the guard act resets. */
  keepFullModels(): Promise<ModelsView>;
  /** The models Codex offers the signed-in account. */
  codexModels(): Promise<CodexModel[]>;
  worktrees(): Promise<Worktree[]>;
  removeWorktree(role: Role, task: string): Promise<void>;
  /** Confirm a SPEC task assignment. Plugin stories retain their own workflow. */
  assignTask(task: string, role: Role): Promise<void>;
  proposeAssignments(specId: string): Promise<void>;
  startTask(task: string): Promise<Role>;
  prepareGitBase(checkout: string): Promise<void>;
  initialCommitFiles(checkout: string): Promise<string[]>;
  createInitialCommit(checkout: string, files: string[], message: string): Promise<void>;
  /** Run a bot that doesn't write code on the repo, with the PO's words. */
  /** Start a run. `asked` is what the PO typed, kept in the bot's conversation; the prompt by default. */
  runBot(role: Role, prompt: string, asked?: Asked): Promise<void>;
  /** The next actions with the bot the Studio core routes each one to (ADR-0005). */
  nextActions(proposals: Proposal[]): Promise<Planned[]>;
  /** Run a next action with its routed bot, or `runner` when the PO picks; `remember` saves the pick. Returns the bot. */
  dispatchAction(action: NextAction, runner: Role | null, remember: boolean): Promise<Role>;
  /** Send `prompt` into the bot's last conversation (Claude Code only), after a cut-off run. */
  continueBot(role: Role, prompt: string): Promise<void>;
  stopBot(role: Role): Promise<void>;
  approve(role: Role, requestId: string, approve: boolean): Promise<void>;
  /** Answer a bot's questions: question text → chosen label(s), or the PO's own words. */
  answerQuestions(role: Role, requestId: string, answers: Record<string, string>): Promise<void>;
  /** Pause or resume one bot, or every running bot when `role` is null. */
  setPaused(role: Role | null, paused: boolean): Promise<void>;
  /** Whether `claude` and `codex` are installed and signed in. */
  setupCheck(): Promise<RuntimeCheck[]>;
  /** Open Terminal on the runtime's install or login command. Resolves to the command, or null when it is ready. */
  setupFix(runtime: Runtime): Promise<string | null>;
}

export const desktopApi: Api = {
  inbox: () => call("inbox_items"),
  document: (id) => call("document_view", { id }),
  diff: (path, commit) => call("document_diff", { path, commit }),
  documents: () => call("documents"),
  search: (query) => call("search", { query }),
  answer: (id, line, key, note) => call("answer_question", { id, line, key, note }),
  answerInWords: (id, line, words) => call("answer_in_words", { id, line, words }),
  resolveGreyZone: (id, line, field, text) => call("resolve_grey_zone", { id, line, field, text }),
  fillGreyZones: (id, prompt, label) => call("fill_grey_zones", { id, prompt, label }),
  requestChanges: (id, note) => call("request_changes", { id, note }),
  runCheck: (id) => call("run_check", { id }),
  accept: (id) => call("accept", { id }),
  team: () => call("team_list"),
  saveBot: (def) => call("team_save", { def }),
  teamModels: () => call("team_models"),
  applyTemplate: (template) => call("team_use_template", { template }),
  saveTeamModels: (settings) => call("team_models_save", { settings }),
  keepFullModels: () => call("guard_keep_full"),
  codexModels: () => call("codex_model_list"),
  worktrees: () => call("worktrees"),
  removeWorktree: (role, task) => call("worktree_remove", { role, task }),
  proposeAssignments: (specId) => call("propose_assignments", { specId }),
  prepareGitBase: (checkout) => call("prepare_git_base", { checkout }),
  initialCommitFiles: (checkout) => call("initial_commit_files", { checkout }),
  createInitialCommit: (checkout, files, message) => call("create_initial_commit", { checkout, files, message }),
  startTask: (task) => call("start_task", { task }),
  assignTask: (task, role) => call("assign_task", { task, role }),
  runBot: (role, prompt, asked) => call("run_bot", { role, prompt, asked: asked ?? null }),
  nextActions: (proposals) => call("next_actions", { proposals }),
  dispatchAction: (action, runner, remember) => call("dispatch_action", { action, runner, remember }),
  continueBot: (role, prompt) => call("continue_bot", { role, prompt }),
  stopBot: (role) => call("stop_bot", { role }),
  approve: (role, requestId, approve) => call("approve", { role, requestId, approve }),
  answerQuestions: (role, requestId, answers) => call("answer_questions", { role, requestId, answers }),
  setPaused: (role, paused) => call("set_paused", { role, paused }),
  setupCheck: () => call("setup_check"),
  setupFix: (runtime) => call("setup_fix", { runtime }),
};

export const ApiContext = createContext<Api>(desktopApi);

export function useApi(): Api {
  return useContext(ApiContext);
}

/** Which status a document leaves when the PO accepts it. */
export const ACCEPTABLE_FROM: Record<string, string> = { idea: "draft", adr: "proposed", spec: "draft" };
