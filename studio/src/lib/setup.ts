// What the setup wizard needs from the backend. Tests and a plain browser pass a sample.
import * as backend from "./backend";
import { t } from "./i18n";
import { localized, desktopRequirements } from "./requirements";
import type { Board, ConclaveConfig, InitOptions, InitPreview, InstallPlan, RepoInfo, ToolCheck } from "./types";
import { SAMPLE_BOARD } from "./sample";

export interface SetupApi {
  /** Read the repository again: stack, SDD framework, harness. */
  inspect(): Promise<RepoInfo>;
  preview(options: Partial<InitOptions>): Promise<InitPreview>;
  /** git and gh, to tell whether GitHub research can work. */
  tools(): Promise<ToolCheck[]>;
  /** How this Mac can install an SDD framework and set the repository up for it. */
  plan(framework: string): Promise<InstallPlan>;
  run(framework: string, method: string, onLine: (line: string) => void): Promise<boolean>;
  stop(): Promise<void>;
  terminal(framework: string, method: string): Promise<string>;
  /** Write the config, the folders and the team. */
  init(options: InitOptions): Promise<Board>;
}

export function desktopSetup(path: string): SetupApi {
  const install = localized(desktopRequirements);
  return {
    inspect: () => backend.inspectRepo(path),
    preview: (options) => backend.initPreview(options),
    tools: () => backend.onboardingTools(),
    plan: (framework) => install.plan(framework),
    run: (framework, method, onLine) => install.run(framework, method, onLine),
    stop: () => install.stop(),
    terminal: (framework, method) => install.terminal(framework, method),
    init: (options) => backend.initRepo(options),
  };
}

export const SETUP_STEPS = [t("Scan"), t("Framework"), t("Language & team"), t("Folders"), t("Research"), t("Review")] as const;

/** The frameworks `conclave init` knows, with the folder each one keeps its files in. */
export const FRAMEWORKS: { id: string; name: string; folder: string; about: string }[] = [
  { id: "openspec", name: "OpenSpec", folder: "openspec/", about: t("Changes and specs under openspec/. conclave exports to its format.") },
  { id: "spec-kit", name: "GitHub Spec Kit", folder: ".specify/", about: t("Specs, plans and tasks under .specify/.") },
  { id: "gsd", name: "GSD", folder: ".planning/", about: t("Get Shit Done planning files under .planning/.") },
  { id: "none", name: t("None"), folder: "docs/adr, docs/specs", about: t("Plain markdown ADRs and specs, no other tool.") },
];

export const SOURCES: { id: string; name: string; about: string }[] = [
  { id: "docs", name: t("Versioned official docs"), about: t("Context7, pinned to the versions in your lockfiles.") },
  { id: "web", name: t("Web search"), about: t("For news, changelogs and anything Context7 lacks.") },
  { id: "repo", name: t("The repo"), about: t("Code, lockfiles and git log.") },
  { id: "github", name: t("GitHub issues and PRs"), about: t("Uses gh, signed in on this Mac.") },
  { id: "tracker", name: t("Jira / Linear"), about: t("Needs a Jira or Linear connector in Claude Code.") },
];

export type Kind = "idea" | "adr" | "spec" | "sprint";
export const KINDS: { kind: Kind; name: string }[] = [
  { kind: "idea", name: t("Ideas") },
  { kind: "adr", name: t("ADRs") },
  { kind: "spec", name: t("Specs") },
  { kind: "sprint", name: t("Sprints") },
];

/** Every answer, taken from the config a preview returned. */
export function answersFrom(config: ConclaveConfig): Required<InitOptions> {
  const { lang, framework, team_mode, idea_dir, adr_dir, spec_dir, sprint_dir, idea_prefix, adr_prefix, spec_prefix, sprint_prefix, sources } = config;
  return { lang, framework, team_mode, idea_dir, adr_dir, spec_dir, sprint_dir, idea_prefix, adr_prefix, spec_prefix, sprint_prefix, sources };
}

/** The config keys each step changes: the preview highlights them. */
export const STEP_KEYS: string[][] = [[], ["framework"], ["lang", "team_mode"], ["idea_dir", "adr_dir", "spec_dir", "sprint_dir", "idea_prefix", "adr_prefix", "spec_prefix", "sprint_prefix"], ["sources"], []];

const DEFAULTS: ConclaveConfig = {
  version: 1,
  lang: "en",
  team_mode: "solo",
  framework: "none",
  idea_dir: "docs/ideas",
  adr_dir: "docs/adr",
  spec_dir: "docs/specs",
  sprint_dir: "docs/sprints",
  idea_prefix: "IDEA",
  adr_prefix: "ADR",
  spec_prefix: "SPEC",
  sprint_prefix: "SPRINT",
  sources: ["docs", "web", "repo", "github", "tracker"],
  stack: ["TypeScript", "Node.js"],
};

function toml(config: ConclaveConfig): string {
  // Arrays on one line per item, the way conclave's TOML writer lays them out.
  const value = (v: unknown) => (Array.isArray(v) ? `[\n${v.map((item) => `    ${JSON.stringify(item)},`).join("\n")}\n]` : JSON.stringify(v));
  const lines = Object.entries(config).map(([key, v]) => `${key} = ${value(v)}`);
  return ["# conclave configuration. Edit it by hand or run `conclave init --force`.", ...lines].join("\n");
}

const SAMPLE_PLANS: Record<string, InstallPlan> = {
  openspec: {
    tool: "openspec",
    title: "Set up OpenSpec",
    summary: "Installs the framework's command, then runs its own setup in this repository. Nothing is committed: you will see the new files in git status.",
    update: false,
    methods: [
      { id: "binary", title: "Standalone binary", note: "No Node.js needed. Installs to ~/.local/bin and checks the download against the release's SHA256SUMS.", recommended: true, command: 'curl -fsSL https://raw.githubusercontent.com/Fission-AI/OpenSpec/main/scripts/binary/install.sh | sh && "$HOME/.local/bin/openspec" init --tools claude,codex', source: "github.com/Fission-AI/OpenSpec · docs/installation.md", run_label: "Install and set up" },
      { id: "npm", title: "npm", note: "The global npm package. Needs Node.js 22.20 or newer.", recommended: false, command: "npm install -g @fission-ai/openspec@latest && openspec init --tools claude,codex", source: "github.com/Fission-AI/OpenSpec · docs/installation.md", run_label: "Install and set up" },
    ],
  },
  "spec-kit": { tool: "spec-kit", title: "Set up GitHub Spec Kit", summary: "Spec Kit needs Python 3.11 or newer and uv, and uv is not on this Mac. Install uv from docs.astral.sh/uv, then check again.", update: false, methods: [] },
  gsd: {
    tool: "gsd",
    title: "Set up GSD",
    summary: "Installs the framework's command, then runs its own setup in this repository. Nothing is committed: you will see the new files in git status.",
    update: false,
    methods: [{ id: "npx", title: "npx", note: "Adds the GSD commands for Claude Code to this repository only.", recommended: true, command: "npx -y @opengsd/gsd-core@latest --claude --local", source: "github.com/open-gsd/gsd-core", run_label: "Install and set up" }],
  },
};

/** The wizard on sample data: a repository with no framework yet and an existing docs/specs. */
export function sampleSetup(repo: RepoInfo, output: string[] = ["Downloading openspec…", "✔ openspec/ created"], ok = true): SetupApi {
  let info = repo;
  return {
    inspect: async () => info,
    preview: async (options) => {
      const config: ConclaveConfig = { ...DEFAULTS, framework: info.framework === "multiple" ? "none" : info.framework, ...options } as ConclaveConfig;
      if (config.adr_dir.startsWith("/") || config.adr_dir.includes("..")) throw new Error("the ADR folder must be a path inside the repository, like docs/adr");
      const folders = [config.idea_dir, config.adr_dir, config.spec_dir, config.sprint_dir].map((path) => ({ path, exists: path === "docs/specs", files: path === "docs/specs" ? 3 : 0 }));
      return { config, toml: toml(config), folders };
    },
    tools: async () => [
      { name: "git", ok: true, detail: "git 2.47.1 · user.name and user.email set" },
      { name: "gh", ok: true, detail: "gh 2.62.0 · signed in as octocat" },
    ],
    plan: async (framework) => {
      const plan = SAMPLE_PLANS[framework];
      if (!plan) throw new Error(`unknown framework \`${framework}\``);
      return plan;
    },
    run: async (framework, _method, onLine) => {
      output.forEach(onLine);
      if (ok) info = { ...info, framework };
      return ok;
    },
    stop: async () => undefined,
    terminal: async (framework, method) => SAMPLE_PLANS[framework]?.methods.find((m) => m.id === method)?.command ?? "",
    init: async () => SAMPLE_BOARD,
  };
}
