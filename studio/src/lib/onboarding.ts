// What the first-launch screens need from the backend. Tests pass their own implementation.
import { tauriApi } from "./api";
import * as backend from "./backend";
import type { BotDef, InitOptions, Opened, Project, RepoInfo, Runtime, RuntimeCheck, ToolCheck } from "./types";
import { t } from "./i18n";

export interface OnboardingApi {
  runtimes(): Promise<RuntimeCheck[]>;
  /** Open Terminal on the runtime's install or login command. */
  fix(runtime: Runtime): Promise<string | null>;
  tools(): Promise<ToolCheck[]>;
  /** The native folder picker. Null when the PO cancels. */
  pickFolder(): Promise<string | null>;
  inspect(path: string): Promise<RepoInfo>;
  /** Open the repository and, when it has no conclave config yet, set it up with `options`. */
  start(info: RepoInfo, options: InitOptions): Promise<Opened>;
  team(): Promise<BotDef[]>;
  saveBot(def: BotDef): Promise<BotDef>;
  finish(importPrevious: boolean): Promise<Project[]>;
}

export const tauriOnboarding: OnboardingApi = {
  runtimes: () => tauriApi.setupCheck(),
  fix: (runtime) => tauriApi.setupFix(runtime),
  tools: () => backend.onboardingTools(),
  pickFolder: () => backend.pickFolder(),
  inspect: (path) => backend.inspectRepo(path),
  start: async (info, options) => {
    const opened = await backend.openRepo(info.path);
    return info.initialized ? opened : { path: info.path, board: await backend.initRepo(options) };
  },
  team: () => tauriApi.team(),
  saveBot: (def) => tauriApi.saveBot(def),
  finish: (importPrevious) => backend.finishOnboarding(importPrevious),
};

export const STEPS = [t("Welcome"), t("Runtimes"), t("First project"), t("Your team")] as const;

export const RUNTIME_NAMES: Record<Runtime, string> = { claude: "Claude Code", codex: "Codex" };

export function ready(check: RuntimeCheck | undefined): boolean {
  return Boolean(check?.installed && check.logged_in);
}
