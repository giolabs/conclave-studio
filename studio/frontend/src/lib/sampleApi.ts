// An in-memory backend with the design's example ADR, for the browser preview and tests.
import type { Api } from "./api";
import { type PlanPeak, type TeamModels, templateChoice } from "./models";
import { SAMPLE_CODEX_MODELS, SAMPLE_TEAM_MODELS, sampleModelsView } from "./sampleModels";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./sample";
import type { BotDef, DocRow, DocumentView, Impact, InboxItem, Kind, NextAction, Planned, Proposal, Question, Role, Worktree } from "./types";

/** The preview has no Studio core: every proposal is a choice among the bots, `conclave accept` the PO's. */
function sampleRoutes(proposals: Proposal[]): Planned[] {
  const bots: Role[] = ["pm", "tech_lead", "backend", "frontend", "designer", "qa"];
  return proposals.map((p) => {
    const action: NextAction = p.action ? { ...p.action, from: p.from } : { kind: "unknown", artifact: null, area: null, paths: [], command: p.command ?? null, why: null, from: p.from };
    if (action.kind === "accept") return { action, route: { runner: { type: "po", document: action.artifact }, rule: "po_only", reason: "only the PO can accept" } };
    return { action, route: { runner: { type: "choose", candidates: bots.map((role) => ({ role, reason: "preview" })) }, rule: "po_picks", reason: "pick the bot" } };
  });
}

const QUESTIONS: Question[] = [
  {
    line: 31,
    text: "Where does the user record of truth live?",
    options: [
      { key: "a", text: "Clerk is the source, mirrored to Postgres by webhook", recommended: true },
      { key: "b", text: "Postgres is the source, Clerk only authenticates", recommended: false },
    ],
  },
  {
    line: 34,
    text: "Which session strategy does the API use?",
    options: [
      { key: "a", text: "Short-lived JWT verified at the edge", recommended: true },
      { key: "b", text: "Session lookup on every request", recommended: false },
      { key: "c", text: "Hybrid: JWT plus a revocation list in KV", recommended: false },
    ],
  },
];

const BODY = `# ADR-0005: Auth with Clerk

## Context
- checkout-api needs organizations, invites and SSO for the B2B plan.

## Decision
Adopt Clerk for authentication, organizations and invites.

## Rules
- R-0005-1 MUST verify webhook signatures.

## Verify
\`\`\`bash
! grep -rn "jsonwebtoken" src
\`\`\`
`;

const DESCRIPTIONS: Record<Exclude<Role, "po">, string> = {
  pm: "Turns the PO's ideas into idea documents with a clear problem and outcome.",
  tech_lead: "Authors ADRs and specs, reviews pull requests against accepted decisions.",
  backend: "Implements backend tasks from ready specs, one branch and one PR per task.",
  frontend: "Implements frontend tasks from ready specs, one branch and one PR per task.",
  designer: "Implements design tasks: tokens, components and screens from the design file.",
  qa: "Reviews pull requests against the spec and runs `conclave check`.",
};

function sampleTeam(): BotDef[] {
  return (Object.keys(DESCRIPTIONS) as Exclude<Role, "po">[]).map((role) => ({
    role,
    description: DESCRIPTIONS[role],
    runtime: "claude",
    model: templateChoice("balanced", role)[0],
    effort: templateChoice("balanced", role)[1],
    tools: [],
    handles: [],
    owns: [],
    instructions: role === "tech_lead" ? "# Tech Lead\n\nYou author ADRs and specs with `conclave new adr` and `conclave new spec`.\n\n- Every claim carries an evidence tag: verified or assumed.\n- You propose. You never write `status: accepted`.\n" : `# ${role}\n`,
    path: `.conclave/team/${role.replace("_", "-")}.md`,
    customized: false,
  }));
}

const KINDS: Record<string, Kind> = { IDEA: "idea", ADR: "adr", SPEC: "spec" };

/** The sample board's documents, plus the sprint the specs belong to. */
function sampleDocuments(): DocRow[] {
  const docs: DocRow[] = SAMPLE_BOARD.cards
    .filter((c) => c.status !== null)
    .map((c) => {
      const kind = KINDS[c.id.split("-")[0]];
      return { id: c.id, kind, path: `docs/${kind}/${c.id}.md`, title: c.title, status: c.status ?? "", version: kind === "adr" ? "0.3.0" : null, grey_zones: c.grey_zones, rules: kind === "adr" ? 1 : 0, verify: kind === "adr" ? 1 : 0, start: null, end: null, specs: [] };
    });
  const sprint: DocRow = { id: "SPRINT-0001", kind: "sprint", path: "docs/sprints/SPRINT-0001.md", title: "Organizations and invites", status: "active", version: null, grey_zones: 0, rules: 0, verify: 0, start: "2026-12-07", end: "2026-12-18", specs: ["SPEC-0001", "SPEC-0002"] };
  const ready = ["SPEC-0001", "SPEC-0002"].map((id): DocRow => ({ ...sprint, id, kind: "spec", path: `docs/spec/${id}.md`, title: id === "SPEC-0001" ? "Sprint board" : "Sign-in and orgs", status: "ready", start: null, end: null, specs: [] }));
  return [...docs, ...ready, sprint].sort((a, b) => a.id.localeCompare(b.id));
}

/** The sample backend. `plan` stands for the fullest plan window the runs reported. */
export function sampleApi(plan: PlanPeak | null = null): Api & { calls: string[] } {
  const calls: string[] = [];
  let models: TeamModels = structuredClone(SAMPLE_TEAM_MODELS);
  let keptFull = false;
  let questions = [...QUESTIONS];
  let status = "proposed";
  let team = sampleTeam();
  let worktrees: Worktree[] = [{ role: "backend", task: "SPEC-0001 · T4", branch: "bot/backend/SPEC-0001-t4", path: "~/sample/checkout-api/.conclave/studio/worktrees/backend-SPEC-0001-t4" }];
  const card = SAMPLE_BOARD.cards.find((c) => c.id === "ADR-0005")!;
  const impact = (): Impact[] =>
    status !== "proposed"
      ? []
      : [
          { id: "ADR-0005", effect: "status", note: "becomes accepted at version 1.0.0" },
          { id: "SPEC-0003", effect: "unblocks", note: "builds on this decision" },
          { id: "ADR-0002", effect: "replaces", note: "is replaced by this one: mark it superseded" },
        ];
  const item = (): InboxItem => ({ card: { ...card, grey_zones: questions.length }, author: "tech_lead", questions, errors: [], verify: ['! grep -rn "jsonwebtoken" src'], since_ms: SAMPLE_NOW - 4 * 60_000, impact: impact(), sections: [4 - Math.min(questions.length, 1), 4], unresolved: [] });
  const doc = (): DocumentView => ({
    id: "ADR-0005",
    kind: "adr",
    owner: null,
    path: "docs/adr/ADR-0005-auth-with-clerk.md",
    title: "Auth with Clerk",
    status,
    steps: ["proposed", "accepted", "superseded", "rejected"],
    version: "0.3.0",
    source: `---\nkind: adr\nid: ADR-0005\nstatus: ${status}\n---\n${BODY}`,
    body: BODY,
    questions,
    verify: ['! grep -rn "jsonwebtoken" src'],
    errors: [],
    grey_zones: questions.length,
    versions: [{ commit: "a1b2c3d", date: "2026-12-10", subject: "Propose ADR-0005" }],
    impact: impact(),
  });
  return {
    calls,
    inbox: async () => (status === "proposed" ? [item()] : []),
    document: async () => doc(),
    diff: async () => "--- a/docs/adr/ADR-0005-auth-with-clerk.md\n+++ b/docs/adr/ADR-0005-auth-with-clerk.md\n-- [ ] Where does the user record of truth live?\n+- [x] Where does the user record of truth live? → a) Clerk",
    documents: async () => sampleDocuments(),
    search: async (query) => {
      calls.push(`search ${query}`);
      const q = query.toLowerCase();
      return sampleDocuments()
        .filter((d) => `${d.id} ${d.title}`.toLowerCase().includes(q))
        .map((d) => ({ id: d.id, kind: d.kind, path: d.path, title: d.title, status: d.status, snippet: `${d.title} (${d.status})` }));
    },
    resolveGreyZone: async (id, line, field, text) => {
      calls.push(`resolve ${id} ${field ?? line} "${text}"`);
    },
    answerInWords: async (id, line, words) => {
      calls.push(`answer ${id} ${line} "${words}"`);
    },
    answer: async (id, line, key, note) => {
      calls.push(`answer ${id} ${line} ${key} ${note ?? ""}`.trim());
      questions = questions.filter((q) => q.line !== line);
    },
    requestChanges: async (id, note) => {
      calls.push(`changes ${id} ${note}`);
    },
    runCheck: async (id) => {
      calls.push(`check ${id}`);
      return [{ id, path: "docs/adr/ADR-0005-auth-with-clerk.md", command: '! grep -rn "jsonwebtoken" src', ok: true, code: 0, stdout: "", stderr: "" }];
    },
    accept: async (id) => {
      calls.push(`accept ${id}`);
      status = "accepted";
      return status;
    },
    team: async () => team,
    saveBot: async (def) => {
      calls.push(`save ${def.role} ${def.runtime}`, `model ${def.role} ${def.model} ${def.effort}`);
      const saved = { ...def, customized: true };
      team = team.map((d) => (d.role === def.role ? saved : d));
      return saved;
    },
    teamModels: async () => sampleModelsView(team, models, plan, keptFull),
    applyTemplate: async (template) => {
      calls.push(`template ${template}`);
      team = team.map((d) => {
        const [model, effort] = templateChoice(template, d.role);
        return { ...d, runtime: "claude", model, effort, customized: true };
      });
      models = { ...models, template };
      return sampleModelsView(team, models, plan, keptFull);
    },
    saveTeamModels: async (settings) => {
      calls.push(`team models ${JSON.stringify(settings)}`);
      models = settings;
      return sampleModelsView(team, models, plan, keptFull);
    },
    keepFullModels: async () => {
      calls.push("keep full models");
      keptFull = true;
      return sampleModelsView(team, models, plan, keptFull);
    },
    codexModels: async () => SAMPLE_CODEX_MODELS,
    worktrees: async () => worktrees,
    removeWorktree: async (role, task) => {
      calls.push(`remove ${role} ${task}`);
      worktrees = worktrees.filter((w) => !(w.role === role && w.task === task));
    },
    proposeAssignments: async (id) => { calls.push(`suggest assignments ${id}`); },
    prepareGitBase: async () => { calls.push("prepare git base"); },
    initialCommitFiles: async () => [],
    createInitialCommit: async () => { calls.push("initial commit"); },
    startTask: async (task) => {
      calls.push(`start ${task}`);
      return SAMPLE_BOARD.cards.find((card) => card.id === task)?.implementer ?? "backend";
    },
    assignTask: async (task, role) => {
      calls.push(`assign ${task} ${role}`);
    },
    runBot: async (role, prompt) => {
      calls.push(`run ${role} ${prompt}`);
    },
    nextActions: async (proposals) => sampleRoutes(proposals),
    dispatchAction: async (action, runner) => {
      const role = runner ?? "pm";
      calls.push(`dispatch ${action.kind} ${action.artifact ?? action.command ?? ""} ${role}`);
      return role;
    },
    continueBot: async (role, prompt) => {
      calls.push(`continue ${role} ${prompt}`);
    },
    stopBot: async (role) => {
      calls.push(`stop ${role}`);
    },
    approve: async (role, requestId, ok) => {
      calls.push(`approve ${role} ${requestId} ${ok}`);
    },
    answerQuestions: async (role, requestId, answers) => {
      calls.push(`answer ${role} ${requestId} ${JSON.stringify(answers)}`);
    },
    setPaused: async (role, paused) => {
      calls.push(`${paused ? "pause" : "resume"} ${role ?? "all"}`);
    },
    setupCheck: async () => {
      calls.push("setup");
      return [
        { runtime: "claude", installed: true, version: "2.1.320 (Claude Code)", logged_in: true, detail: null, fix: null },
        { runtime: "codex", installed: true, version: "codex-cli 0.175.0", logged_in: false, detail: "Not logged in", fix: "codex login" },
      ];
    },
    setupFix: async (runtime) => {
      calls.push(`fix ${runtime}`);
      return runtime === "codex" ? "codex login" : null;
    },
  };
}
