import { GitBranch, Pause, Play, Settings2, Square } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { type BotLive, statusLabel } from "../lib/bots";
import { ROLES, activityVerb, ago } from "../lib/format";
import type { Activity, BotDef, BoardCard, Role, Runtime, Worktree } from "../lib/types";
import { Avatar } from "./Avatar";
import { EDGES } from "./FlowScreen";
import { Toolbar } from "./Toolbar";

const CODERS: Role[] = ["backend", "frontend", "designer"];
const RUNTIMES: { value: Runtime; label: string }[] = [
  { value: "claude", label: "Claude Code" },
  { value: "codex", label: "Codex" },
];

const button = "flex h-7 items-center gap-1.5 rounded-[9px] border border-line-strong px-[11px] text-[12.5px] font-medium text-ink hover:bg-hover disabled:opacity-50";
const primary = "flex h-7 items-center gap-1.5 rounded-[9px] bg-accent px-[11px] text-[12.5px] font-semibold text-on-accent disabled:opacity-50";
const field = "rounded-[9px] border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent";

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <div className="flex items-center border-b border-line pb-2 text-[13px] font-semibold">
        <h2 className="flex-1">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Start work: coding bots take a ready task (in their own worktree), the others a message. */
function Start({ role, running, paused, tasks, onError }: { role: Role; running: boolean; paused: boolean; tasks: BoardCard[]; onError: (e: string) => void }) {
  const api = useApi();
  const [task, setTask] = useState("");
  const [prompt, setPrompt] = useState("");
  const fail = (e: unknown) => onError(String(e));
  if (running) {
    return (
      <div className="flex items-center gap-2">
        <button className={button} onClick={() => api.setPaused(role, !paused).catch(fail)}>
          {paused ? <Play size={12} /> : <Pause size={12} />} {paused ? "Resume" : "Pause"}
        </button>
        <button className={button} onClick={() => api.stopBot(role).catch(fail)}>
          <Square size={12} /> Stop
        </button>
      </div>
    );
  }
  if (CODERS.includes(role)) {
    return (
      <div className="flex items-center gap-2">
        <select aria-label="Task to assign" value={task} onChange={(e) => setTask(e.target.value)} className={field}>
          <option value="">{tasks.length ? "Pick a ready task" : "No ready tasks"}</option>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>{`${t.id} · ${t.title}`}</option>
          ))}
        </select>
        <button className={primary} disabled={!task} onClick={() => api.assignTask(task, role).then(() => setTask(""), fail)}>
          <Play size={12} /> Assign task
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <input aria-label={`Message to ${ROLES[role].name}`} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="What should it do?" className={`${field} w-[280px]`} />
      <button className={primary} disabled={!prompt.trim()} onClick={() => api.runBot(role, prompt.trim()).then(() => setPrompt(""), fail)}>
        <Play size={12} /> Run
      </button>
    </div>
  );
}

/** A runtime asks the PO before a tool call (Codex approvals, Claude through the bridge). */
export function Approval({ role, live, onError }: { role: Role; live: BotLive; onError: (e: string) => void }) {
  const api = useApi();
  const [sent, setSent] = useState<string | null>(null);
  const a = live.approval;
  if (!a || sent === a.requestId) return null;
  const answer = (ok: boolean) => api.approve(role, a.requestId, ok).then(() => setSent(a.requestId), (e: unknown) => onError(String(e)));
  return (
    <div role="alert" className="needs-po flex items-center gap-3 rounded-xl border border-needs-po bg-needs-po-soft px-4 py-2.5 text-[12.5px]">
      <span className="flex-1 text-ink">
        {ROLES[role].name} asks to <b>{a.action}</b>
      </span>
      <button className={button} onClick={() => answer(false)}>Decline</button>
      <button className={primary} onClick={() => answer(true)}>Approve</button>
    </div>
  );
}

function Settings({ def, onSaved, onError }: { def: BotDef; onSaved: (d: BotDef) => void; onError: (e: string) => void }) {
  const api = useApi();
  const [draft, setDraft] = useState(def);
  useEffect(() => setDraft(def), [def]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(def);
  const set = (patch: Partial<BotDef>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <Section title="Settings" aside={<span className="text-[11.5px] font-normal text-ink-2">{def.customized ? def.path : `Default · saving writes ${def.path}`}</span>}>
      <div className="flex items-center gap-3 text-[12.5px]">
        <span className="w-20 text-ink-2">Runtime</span>
        <div role="radiogroup" aria-label="Runtime" className="flex rounded-[9px] border border-line p-0.5">
          {RUNTIMES.map((r) => (
            <button key={r.value} role="radio" aria-checked={draft.runtime === r.value} onClick={() => set({ runtime: r.value })} className={`rounded-[7px] px-2.5 py-1 ${draft.runtime === r.value ? "bg-accent-soft font-semibold text-accent-text" : "text-ink-2"}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-3 text-[12.5px]">
        <span className="w-20 text-ink-2">Model</span>
        <input value={draft.model ?? ""} onChange={(e) => set({ model: e.target.value.trim() || null })} placeholder="Runtime default" className={`${field} w-[280px] font-mono`} />
      </label>
      <label className="flex items-center gap-3 text-[12.5px]">
        <span className="w-20 text-ink-2">Tools</span>
        <input value={draft.tools.join(", ")} onChange={(e) => set({ tools: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} placeholder="Runtime default (Claude Code tool names)" className={`${field} flex-1 font-mono`} />
      </label>
      <p className="pl-[92px] text-[11.5px] text-ink-3"><code className="font-mono">conclave accept</code> is always denied: only you accept (BR-1).</p>
      <label className="flex flex-col gap-1.5 text-[12.5px]">
        <span className="text-ink-2">Instructions</span>
        <textarea aria-label="Instructions" value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} rows={9} className={`${field} font-mono text-[12px] leading-5`} />
      </label>
      <div className="flex justify-end gap-2">
        <button className={button} disabled={!dirty} onClick={() => setDraft(def)}>Discard</button>
        <button className={primary} disabled={!dirty} onClick={() => api.saveBot(draft).then(onSaved, (e: unknown) => onError(String(e)))}>Save</button>
      </div>
    </Section>
  );
}

function Worktrees({ role, list, onRemoved, onError }: { role: Role; list: Worktree[]; onRemoved: () => void; onError: (e: string) => void }) {
  const api = useApi();
  const mine = list.filter((w) => w.role === role);
  return (
    <Section title="Worktrees" aside={<span className="text-[11.5px] font-normal text-ink-2">one branch per task</span>}>
      {mine.length === 0 && <p className="text-xs text-ink-3">No worktrees. Assigning a task creates one.</p>}
      {mine.map((w) => (
        <div key={w.task} className="flex items-center gap-2.5 text-[12.5px]">
          <GitBranch size={13} className="text-ink-3" />
          <span className="font-mono text-[11.5px]">{w.branch}</span>
          <span className="flex-1 truncate font-mono text-[11px] text-ink-3" title={w.path}>{w.path}</span>
          <button className={button} onClick={() => api.removeWorktree(role, w.task).then(onRemoved, (e: unknown) => onError(String(e)))}>Remove</button>
        </div>
      ))}
    </Section>
  );
}

function Handoffs({ role }: { role: Role }) {
  const from = EDGES.filter(([, to]) => to === role).map(([f]) => f);
  const to = EDGES.filter(([f]) => f === role).map(([, t]) => t);
  const row = (label: string, roles: Role[]) => (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-24 text-ink-2">{label}</span>
      {roles.map((r) => (
        <span key={r} title={ROLES[r].name}><Avatar role={r} size={20} /></span>
      ))}
    </div>
  );
  return (
    <Section title="Handoffs">
      {row("Receives from", from)}
      {row("Hands off to", to)}
    </Section>
  );
}

function History({ role, activity, now }: { role: Role; activity: Activity[]; now: number }) {
  const mine = activity.filter((a) => a.handoff.from === role || a.handoff.to === role);
  return (
    <Section title="History">
      {mine.length === 0 && <p className="text-xs text-ink-3">No handoffs yet.</p>}
      <ul className="flex flex-col gap-2">
        {mine.map((a) => (
          <li key={`${a.handoff.artifact}-${a.handoff.at_ms}`} className="flex gap-2 text-xs">
            <span className="w-9 shrink-0 font-mono text-[11px] text-ink-3">{ago(a.handoff.at_ms, now)}</span>
            <span className="flex-1 text-ink-2">
              {a.handoff.from === role ? activityVerb(a) : `received it from ${ROLES[a.handoff.from].name}`}
            </span>
            <span className="font-mono text-[10.5px] text-ink">{a.handoff.artifact}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export interface BotScreenProps {
  role: Role;
  live: BotLive | undefined;
  cards: BoardCard[];
  activity: Activity[];
  now: number;
  /** Opens the setup screen, offered when a run is blocked (CLI missing or signed out). */
  onSetup?: () => void;
}

export function BotScreen({ role, live, cards, activity, now, onSetup }: BotScreenProps) {
  const api = useApi();
  const [def, setDef] = useState<BotDef | null>(null);
  const [trees, setTrees] = useState<Worktree[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.team().then((t) => setDef(t.find((d) => d.role === role) ?? null), (e: unknown) => setError(String(e)));
    api.worktrees().then(setTrees, (e: unknown) => setError(String(e)));
  }, [api, role]);
  useEffect(load, [load]);
  const status = live?.status ?? "idle";
  const running = status === "thinking" || status === "working" || status === "waiting_for_po" || status === "paused";
  const ready = cards.filter((c) => c.stage === "tasks" && c.holder === "po" && c.status === null);
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={ROLES[role].name} breadcrumb={`team / ${role.replace("_", "-")}`} />
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex max-w-[860px] flex-col gap-6 px-6 py-5">
          <header className="flex items-start gap-3">
            <Avatar role={role} size={40} status={status} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-2">
                <h2 className="text-[18px] font-semibold">{ROLES[role].name}</h2>
                <span data-testid="bot-status" className="text-xs text-ink-2">{statusLabel(live)}</span>
              </div>
              <p className="text-[12.5px] text-ink-2">{def?.description}</p>
              {def && <p className="font-mono text-[11px] text-ink-3">{`${def.runtime === "codex" ? "Codex" : "Claude Code"} · ${def.model ?? "default model"} · ${def.path}`}</p>}
            </div>
            <Start role={role} running={running} paused={status === "paused"} tasks={ready} onError={setError} />
          </header>
          {status === "blocked" && (
            <div role="alert" className="flex items-center gap-3 rounded-xl border border-bad bg-bad-soft px-4 py-2.5 text-[12.5px]">
              <span className="flex-1 text-ink">{live?.action ?? "The last run failed."}</span>
              {onSetup && (
                <button className={button} onClick={onSetup}>
                  <Settings2 size={12} /> Open setup
                </button>
              )}
            </div>
          )}
          {live && <Approval role={role} live={live} onError={setError} />}
          {live?.lastText && <p className="rounded-xl bg-subtle px-4 py-3 text-[12.5px] whitespace-pre-wrap text-ink-2">{live.lastText}</p>}
          {def && <Settings def={def} onSaved={setDef} onError={setError} />}
          {CODERS.includes(role) && <Worktrees role={role} list={trees} onRemoved={load} onError={setError} />}
          <Handoffs role={role} />
          <History role={role} activity={activity} now={now} />
        </div>
      </div>
    </main>
  );
}
