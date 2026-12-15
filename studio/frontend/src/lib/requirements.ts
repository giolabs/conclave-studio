// What the requirements screen needs from the backend. Tests and a plain browser pass a sample.
import * as backend from "./backend";
import { t } from "./i18n";
import type { InstallPlan, RepairChange, Requirement } from "./types";

export interface RequirementsApi {
  check(): Promise<Requirement[]>;
  plan(tool: string): Promise<InstallPlan>;
  /** Run a method the PO picked. Resolves with whether the command succeeded. */
  run(tool: string, method: string, onLine: (line: string) => void): Promise<boolean>;
  stop(): Promise<void>;
  /** Open Terminal on a method's command, or on the tool's own sign-in when `method` is null. */
  terminal(tool: string, method: string | null): Promise<string>;
  logPath(): Promise<string>;
  /** Show Studio's own log in Finder. Resolves to its path. */
  openLogs(): Promise<string>;
  changes(): Promise<RepairChange[]>;
  apply(ids: string[]): Promise<string[]>;
}

export const desktopRequirements: RequirementsApi = {
  check: backend.requirementsCheck,
  plan: backend.installPlan,
  run: backend.installRun,
  stop: backend.installStop,
  terminal: backend.installTerminal,
  logPath: backend.installLog,
  openLogs: backend.openLogs,
  changes: backend.repairChanges,
  apply: backend.repairApply,
};

/** The same API with the text the backend wrote (in English) shown in the app's language. */
export function localized(api: RequirementsApi): RequirementsApi {
  return {
    ...api,
    check: async () => (await api.check()).map((row) => ({ ...row, name: t(row.name), detail: t(row.detail), pill: t(row.pill) })),
    plan: async (tool) => {
      const plan = await api.plan(tool);
      const methods = plan.methods.map((m) => ({ ...m, title: t(m.title), note: t(m.note), run_label: t(m.run_label) }));
      return { ...plan, title: t(plan.title), summary: t(plan.summary), methods };
    },
    changes: async () => (await api.changes()).map((change) => ({ ...change, title: t(change.title) })),
  };
}

/** Rows that keep bots from working: optional ones and ready ones do not count. */
export function needsAttention(row: Requirement): boolean {
  return row.status === "missing" || row.status === "outdated" || row.status === "incomplete";
}

const SAMPLE_ROWS: Requirement[] = [
  { id: "claude", scope: "mac", name: "Claude Code", detail: "claude 2.1.341 · signed in", status: "ready", pill: "Ready", action: null },
  { id: "codex", scope: "mac", name: "Codex", detail: "codex 0.174.0 · Studio needs 0.175.0 or newer", status: "outdated", pill: "Outdated", action: "update" },
  { id: "git", scope: "mac", name: "git", detail: "git 2.47.1 · user.name and user.email set", status: "ready", pill: "Ready", action: null },
  { id: "gh", scope: "mac", name: "GitHub CLI (gh)", detail: "Needed to open pull requests for coding bots", status: "missing", pill: "Missing", action: "install" },
  { id: "conclave", scope: "mac", name: "conclave command", detail: "Built into Studio. Optional: adds conclave to your terminal and to Claude Code", status: "optional", pill: "Not on PATH", action: "add_to_path" },
  { id: "config", scope: "project", name: "conclave config", detail: ".conclave/config.toml · lang en · no SDD framework", status: "ready", pill: "Ready", action: null },
  { id: "team", scope: "project", name: "Bot definitions", detail: ".conclave/team/ has 4 of 6 bots (missing designer, qa)", status: "incomplete", pill: "Incomplete", action: "review" },
  { id: "plugin", scope: "project", name: "conclave plugin for Claude Code", detail: "Skills for ADRs, specs and checks, for bots running on Claude Code", status: "missing", pill: "Not installed", action: "install" },
  { id: "gitignore", scope: "project", name: ".gitignore entries", detail: ".conclave/studio/ and the local memory are ignored", status: "ready", pill: "Ready", action: null },
];

const SAMPLE_PLANS: Record<string, InstallPlan> = {
  gh: {
    tool: "gh",
    title: "Install GitHub CLI",
    summary: "Coding bots use gh to open pull requests. Studio found Homebrew on this Mac.",
    update: false,
    methods: [
      { id: "brew", title: "Homebrew", note: "No password needed. Update later with brew upgrade gh.", recommended: true, command: "brew install gh", source: "formulae.brew.sh/formula/gh", run_label: "Run install" },
      { id: "pkg", title: "Official installer (.pkg)", note: "Opens the GitHub CLI releases page. Download the macOS .pkg and open it: macOS asks for your password there, not Studio.", recommended: false, command: "open https://github.com/cli/cli/releases/latest", source: "github.com/cli/cli/releases", run_label: "Open download page" },
    ],
  },
  codex: {
    tool: "codex",
    title: "Update Codex",
    summary: "It was installed with Homebrew, so it updates the same way.",
    update: true,
    methods: [{ id: "brew", title: "Homebrew", note: "No password needed. Update later with brew upgrade --cask codex.", recommended: true, command: "brew upgrade --cask codex", source: "formulae.brew.sh/cask/codex", run_label: "Run update" }],
  },
  conclave: {
    tool: "conclave",
    title: "Add conclave to your PATH",
    summary: "Optional. Lets you run conclave in your own terminal, and gives the Claude Code plugin the same version Studio uses.",
    update: false,
    methods: [{ id: "link", title: "Link in ~/.local/bin", note: "Links ~/.local/bin/conclave to the command built into Studio. No password needed. Remove the link to undo it.", recommended: true, command: "mkdir -p \"$HOME/.local/bin\" && ln -sfn '/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio' \"$HOME/.local/bin/conclave\"", source: "Conclave Studio, this app", run_label: "Add to PATH" }],
  },
  plugin: {
    tool: "plugin",
    title: "Install the conclave plugin",
    summary: "Gives bots on Claude Code the conclave skills. Nothing is committed: you will see the change in git status.",
    update: false,
    methods: [{ id: "project", title: "Enable for this project", note: "Claude Code updates the Giolabs marketplace (or adds it), renames the plugin if it still has its old name, and enables it in this repository's .claude/settings.json.", recommended: true, command: "{ claude plugin marketplace update giolabs || claude plugin marketplace add giolabs/conclave-studio; } && claude plugin install conclave@giolabs --scope project", source: "code.claude.com/docs/en/plugins/cli-reference", run_label: "Run install" }],
  },
};

const DEFINITION = (role: string, title: string) => `---\nrole: ${role}\ndescription: "Works on ${role} tasks."\nruntime: claude  # claude | codex\n---\n# ${title}\n\nDo the task you are given.\n`;

const SAMPLE_CHANGES: RepairChange[] = [
  {
    id: "team",
    title: "Add 2 bot definitions",
    files: [
      { path: ".conclave/team/designer.md", before: null, after: DEFINITION("designer", "Designer") },
      { path: ".conclave/team/qa.md", before: null, after: DEFINITION("qa", "QA") },
    ],
  },
];

/** Sample data with a memory: a finished run or an applied change makes its row ready. */
export function sampleRequirements(output: string[] = ["==> Downloading…", "==> Pouring…", "Done."]): RequirementsApi {
  let rows = SAMPLE_ROWS;
  let changes = SAMPLE_CHANGES;
  const fix = (ids: string[]) => {
    rows = rows.map((r) => (ids.includes(r.id) ? { ...r, status: "ready", pill: "Ready", action: null } : r));
  };
  return {
    check: async () => rows,
    plan: async (tool) => {
      const plan = SAMPLE_PLANS[tool];
      if (!plan) throw new Error(`unknown tool \`${tool}\``);
      return plan;
    },
    run: async (tool, _method, onLine) => {
      output.forEach(onLine);
      fix([tool]);
      return true;
    },
    stop: async () => undefined,
    terminal: async (tool, method) => (method ? (SAMPLE_PLANS[tool]?.methods.find((m) => m.id === method)?.command ?? "") : `${tool} login`),
    logPath: async () => "~/Library/Logs/Conclave Studio/install.log",
    openLogs: async () => "~/Library/Logs/Conclave Studio/studio.log",
    changes: async () => changes,
    apply: async (ids) => {
      const written = changes.filter((c) => ids.includes(c.id)).flatMap((c) => c.files.map((f) => f.path));
      changes = changes.filter((c) => !ids.includes(c.id));
      fix(ids);
      return written;
    },
  };
}
