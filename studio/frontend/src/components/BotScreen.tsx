import { PermissionDetails } from "./PermissionDetails";
import { Resizer, usePanel } from "../lib/resize";
import { Check, ChevronDown, GitBranch, Hand, Lock, Pause, Pencil, Play, Settings2, Square } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { type BotLive, statusLabel } from "../lib/bots";
import { CODERS, ROLES, activityVerb, ago } from "../lib/format";
import { type HistoryEntry, asksYou, summary } from "../lib/history";
import type { Activity, BotDef, BoardCard, Role, Runtime, Worktree } from "../lib/types";
import { Avatar } from "./Avatar";
import { graphiteEnabled } from "./graphite/TitleBar";
import { EDGES } from "./FlowScreen";
import { Toolbar } from "./Toolbar";
import { BotText, ContextMeter, Pill, SectionHead, type Tone } from "./shared";
import { t } from "../lib/i18n";
import { withRuntime } from "../lib/models";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";


const RUNTIMES: { value: Runtime; label: string }[] = [
  { value: "claude", label: t("Claude Code") },
  { value: "codex", label: t("Codex") },
];


function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      <SectionHead title={title}>{aside}</SectionHead>
      {children}
    </section>
  );
}

/** Pause, resume and stop a running bot, in the toolbar. */
function RunControls({ role, paused, onError }: { role: Role; paused: boolean; onError: (e: string) => void }) {
  const api = useApi();
  const fail = (e: unknown) => onError(String(e));
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => api.setPaused(role, !paused).catch(fail)}>
        {paused ? <Play size={13} className="text-ink-2" /> : <Pause size={13} className="text-ink-2" />} {paused ? t("Resume") : t("Pause")}
      </Button>
      <Button variant="outline" size="sm" onClick={() => api.stopBot(role).catch(fail)}>
        <Square size={12} className="text-ink-2" />{" "}{t("Stop")}
      </Button>
    </>
  );
}

/** Start work: coding bots take a ready task (in their own worktree), the others a message. */
function Start({ role, tasks, onError }: { role: Role; tasks: BoardCard[]; onError: (e: string) => void }) {
  const api = useApi();
  const [task, setTask] = useState("");
  const [prompt, setPrompt] = useState("");
  const fail = (e: unknown) => onError(String(e));
  if (CODERS.includes(role)) {
    return (
      <div className="flex items-center gap-2">
        <NativeSelect aria-label={t("Task to assign")} value={task} onChange={(e) => setTask(e.target.value)} className="min-w-0 flex-1">
          <NativeSelectOption value="">{tasks.length ? t("Pick a ready task") : t("No ready tasks")}</NativeSelectOption>
          {tasks.map((t) => (
            <NativeSelectOption key={t.id} value={t.id}>{`${t.id} · ${t.title}`}</NativeSelectOption>
          ))}
        </NativeSelect>
        <Button size="sm" disabled={!task} onClick={() => api.assignTask(task, role).then(() => setTask(""), fail)}>
          <Play size={12} />{" "}{t("Assign task")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Input aria-label={t("Message to {0}", ROLES[role].name)} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t("What should it do?")} className="min-w-0 flex-1" />
      <Button size="sm" disabled={!prompt.trim()} onClick={() => api.runBot(role, prompt.trim()).then(() => setPrompt(""), fail)}>
        <Play size={12} />{" "}{t("Run")}
      </Button>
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
    <div role="alert" className="needs-po grid gap-2.5 rounded-xl border border-needs-po bg-needs-po-soft px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-1 text-ink">{ROLES[role].name}{" "}{t("asks to")}{" "}<b>{a.action}</b></span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => answer(false)}>{t("Decline")}</Button>
          <Button size="sm" onClick={() => answer(true)}>{t("Approve")}</Button>
        </div>
      </div>
      <PermissionDetails approval={a} />
    </div>
  );
}

function Settings({ def, onSaved, onError }: { def: BotDef; onSaved: (d: BotDef) => void; onError: (e: string) => void }) {
  const api = useApi();
  const [draft, setDraft] = useState(def);
  // Start over when the saved definition changes. Done while rendering, not in an effect: an
  // effect also runs after the first render and could undo an edit made right before it.
  const [saved, setSaved] = useState(def);
  if (saved !== def) {
    setSaved(def);
    setDraft(def);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(def);
  const set = (patch: Partial<BotDef>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <Section title={t("Settings")} aside={<span className="text-xs font-normal text-ink-2">{def.customized ? def.path : t("Default · saving writes {0}", def.path)}</span>}>
      <div className="flex items-center gap-3 text-sm">
        <span className="w-20 text-ink-2">{t("Runtime")}</span>
        <div role="radiogroup" aria-label={t("Runtime")} className="flex rounded-lg border border-line p-0.5">
          {RUNTIMES.map((r) => (
            <button key={r.value} role="radio" aria-checked={draft.runtime === r.value} onClick={() => setDraft((d) => withRuntime(d, r.value))} className={`rounded-md px-2.5 py-1 ${draft.runtime === r.value ? "bg-primary-soft font-semibold text-primary-text" : "text-ink-2"}`}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <span className="w-20 text-ink-2">{t("Model")}</span>
        <Input value={draft.model ?? ""} onChange={(e) => set({ model: e.target.value.trim() || null })} placeholder={t("Runtime default")} className="w-[280px] font-mono" />
      </label>
      <label className="flex items-center gap-3 text-sm">
        <span className="w-20 text-ink-2">{t("Tools")}</span>
        <Input value={draft.tools.join(", ")} onChange={(e) => set({ tools: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} placeholder={t("Runtime default (Claude Code tool names)")} className="flex-1 font-mono" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-ink-2">{t("Instructions")}</span>
        <Textarea id="bot-instructions" aria-label={t("Instructions")} value={draft.instructions} onChange={(e) => set({ instructions: e.target.value })} rows={9} className="rounded-xl bg-subtle px-3.5 py-3 font-mono text-xs leading-5" />
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" disabled={!dirty} onClick={() => setDraft(def)}>{t("Discard")}</Button>
        <Button size="sm" disabled={!dirty} onClick={() => api.saveBot(draft).then(onSaved, (e: unknown) => onError(String(e)))}>{t("Save")}</Button>
      </div>
    </Section>
  );
}

function Worktrees({ role, list, onRemoved, onError }: { role: Role; list: Worktree[]; onRemoved: () => void; onError: (e: string) => void }) {
  const api = useApi();
  const mine = list.filter((w) => w.role === role);
  return (
    <Section title={t("Worktrees")} aside={<span className="text-xs font-normal text-ink-2">{t("one branch per task")}</span>}>
      {mine.length === 0 && <p className="text-xs text-ink-3">{t("No worktrees. Assigning a task creates one.")}</p>}
      {mine.map((w) => (
        <div key={w.task} className="flex items-center gap-2.5 text-sm">
          <GitBranch size={13} className="text-ink-3" />
          <span className="font-mono text-xs">{w.branch}</span>
          <span className="flex-1 truncate font-mono text-2xs text-ink-3" title={w.path}>{w.path}</span>
          <Button variant="outline" size="sm" onClick={() => api.removeWorktree(role, w.task).then(onRemoved, (e: unknown) => onError(String(e)))}>{t("Remove")}</Button>
        </div>
      ))}
    </Section>
  );
}

function ToolRow({ name, scope, first = false, children }: { name: string; scope: string; first?: boolean; children: ReactNode }) {
  return (
    <li className={`flex h-[34px] items-center gap-3 px-3 ${first ? "" : "border-t border-line"}`}>
      <span className="w-[150px] shrink-0 truncate font-mono text-2xs font-medium text-ink">{name}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-2">{scope}</span>
      {children}
    </li>
  );
}

/** What the bot may do: its allowed tools, what it must ask for, and what only the PO does. */
function Tools({ def }: { def: BotDef }) {
  return (
    <Section title={t("Tools")}>
      <ul className="rounded-xl border border-line">
        {def.tools.map((tool, i) => (
          <ToolRow key={tool} name={tool} scope={t("allowed without asking")} first={i === 0}>
            <Pill tone="idle"><Check size={10} />{" "}{t("Allowed")}</Pill>
          </ToolRow>
        ))}
        <ToolRow name={def.tools.length ? t("anything else") : t("runtime tools")} scope={def.tools.length ? t("outside the list above") : t("risky calls wait for your approval")} first={def.tools.length === 0}>
          <Pill tone="needs-po"><Hand size={10} />{" "}{t("Asks you")}</Pill>
        </ToolRow>
        <ToolRow name="conclave accept" scope={t("ADRs and specs")}>
          <Pill tone="bad"><Lock size={10} />{" "}{t("PO only")}</Pill>
        </ToolRow>
      </ul>
    </Section>
  );
}

function Handoffs({ role }: { role: Role }) {
  const from = [...new Set(EDGES.filter(([, to]) => to === role).map(([f]) => f))];
  const to = [...new Set(EDGES.filter(([f]) => f === role).map(([, t]) => t))];
  const row = (label: string, roles: Role[]) => (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-[92px] text-ink-2">{label}</span>
      {roles.map((r) => (
        <span key={r} title={ROLES[r].name}><Avatar role={r} size={20} /></span>
      ))}
    </div>
  );
  return (
    <section aria-label={t("Handoffs")} className="flex flex-col gap-2.5 border-b border-line px-4 pt-4 pb-3.5">
      <h2 className="text-sm font-semibold text-ink">{t("Handoffs")}</h2>
      {row(t("Receives from"), from)}
      {row(t("Hands off to"), to)}
    </section>
  );
}

/** How many conversation entries show before "Show older messages". */
const SAID = 40;

/** What the bot said and did in its runs, newest first, kept across turns and restarts. */
function Conversation({ said, now }: { said: HistoryEntry[]; now: number }) {
  const [all, setAll] = useState(false);
  const newest = [...said].reverse();
  const shown = all ? newest : newest.slice(0, SAID);
  return (
    <Section title={t("Conversation")}>
      {said.length === 0 && <p className="text-xs text-ink-3">{t("Nothing yet: what the bot says and does in its runs stays here.")}</p>}
      <ol className="flex flex-col">
        {shown.map((e, i) => {
          const event = e.event ?? null;
          const failed = event?.type === "turn_completed" && !event.ok;
          return (
            <li key={`${e.at_ms}-${i}`} data-testid="said" className="flex gap-2.5 border-b border-line py-2">
              <span className="w-10 shrink-0 pt-px font-mono text-2xs text-ink-3">{ago(e.at_ms, now)}</span>
              {e.asked ? (
                <p className="min-w-0 flex-1 rounded-lg bg-primary-soft px-2.5 py-1.5 text-sm text-ink">
                  <span className="font-semibold">{t("You")}:</span> {e.asked.text}
                  {e.asked.about && <span className="ml-1.5 font-mono text-2xs text-ink-3">{e.asked.about}</span>}
                </p>
              ) : event?.type === "text" ? (
                <BotText text={event.text} className="min-w-0 flex-1 text-sm" />
              ) : (
                <span className={`min-w-0 flex-1 text-xs ${failed ? "text-bad" : asksYou(event) ? "text-needs-po" : "text-ink-2"}`}>{event ? summary(event) : null}</span>
              )}
            </li>
          );
        })}
      </ol>
      {shown.length < newest.length && (
        <button onClick={() => setAll(true)} className="flex items-center gap-1.5 py-2 text-xs font-medium text-ink-2 hover:text-ink">
          <ChevronDown size={12} />{" "}{t("Show older messages")}
        </button>
      )}
    </Section>
  );
}

/** How many history entries show before "Show older history". */
const RECENT = 12;

function History({ role, activity, now }: { role: Role; activity: Activity[]; now: number }) {
  const [all, setAll] = useState(false);
  const mine = activity.filter((a) => a.handoff.from === role || a.handoff.to === role);
  const shown = all ? mine : mine.slice(0, RECENT);
  return (
    <section aria-label={t("History")} className="flex flex-col">
      <h2 className="px-4 pt-3.5 pb-1.5 text-sm font-semibold text-ink">{t("History")}</h2>
      {mine.length === 0 && <p className="px-4 py-2 text-xs text-ink-3">{t("No handoffs yet.")}</p>}
      <ul className="flex flex-col px-4">
        {shown.map((a) => {
          const toYou = a.handoff.from === role && a.handoff.to === "po" && a.handoff.stage !== "done";
          return (
            <li key={`${a.handoff.artifact}-${a.handoff.at_ms}`} className="flex gap-2.5 border-b border-line py-[7px]">
              <span className="w-10 shrink-0 pt-px font-mono text-2xs text-ink-3">{ago(a.handoff.at_ms, now)}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={`text-sm first-letter:uppercase ${toYou ? "text-needs-po" : "text-ink"}`}>{a.handoff.from === role ? activityVerb(a) : t("received it from {0}", ROLES[a.handoff.from].name)}</span>
                <span className="truncate font-mono text-2xs text-ink-2">{`${a.handoff.artifact} · ${a.title}`}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {shown.length < mine.length && (
        <button onClick={() => setAll(true)} className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-ink-2 hover:text-ink">
          <ChevronDown size={12} />{" "}{t("Show older history")}
        </button>
      )}
    </section>
  );
}

const STATUS_TONES: Record<string, Tone> = { thinking: "busy", working: "busy", waiting_for_po: "needs-po", blocked: "bad", paused: "idle", idle: "idle" };

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-mono text-[17px] font-semibold text-ink">{value}</span>
      <span className="text-2xs whitespace-nowrap text-ink-2">{label}</span>
    </div>
  );
}

/** The identity block: big avatar, name and status, what the bot is for and what it has done. */
function Header({ role, live, def, activity }: { role: Role; live: BotLive | undefined; def: BotDef | null; activity: Activity[] }) {
  const status = live?.status ?? "idle";
  const sent = activity.filter((a) => a.handoff.from === role);
  return (
    <header className="flex items-center gap-4 border-b border-line px-6 py-5">
      <Avatar role={role} size={graphiteEnabled() ? 44 : 52} status={status} />
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xl font-semibold text-ink">{ROLES[role].name}</h2>
          <span data-testid="bot-status">
            <Pill tone={STATUS_TONES[status]}>{statusLabel(live)}</Pill>
          </span>
        </div>
        <p className="text-sm leading-[1.4] text-ink-2">{def?.description}</p>
        {def && <p className="truncate font-mono text-2xs text-ink-3">{`${def.runtime === "codex" ? t("Codex") : t("Claude Code")} · ${def.model ?? "default model"} · ${def.path}`}</p>}
      </div>
      <ContextMeter context={live?.context} className="w-[190px]" />
      <div className="flex gap-7">
        <Stat value={sent.length} label={t("handoffs sent")} />
        <Stat value={activity.filter((a) => a.handoff.to === role).length} label={t("received")} />
        <Stat value={sent.filter((a) => a.handoff.to === "po").length} label={t("sent to you")} />
      </div>
    </header>
  );
}

export interface BotScreenProps {
  role: Role;
  live: BotLive | undefined;
  cards: BoardCard[];
  activity: Activity[];
  /** Every bot's kept conversation; Bot detail shows this bot's. */
  history?: HistoryEntry[];
  now: number;
  /** Opens the setup screen, offered when a run is blocked (CLI missing or signed out). */
  onSetup?: () => void;
}

/** What a cut-off bot is told when the PO continues its conversation. The bot reads English. */
const CONTINUE_PROMPT = "Conclave Studio was closed while you were working. Continue where you left off.";

/** Picks up the bot's last conversation, after the app was closed or the run failed. */
function ContinueRun({ role, onError }: { role: Role; onError: (e: string) => void }) {
  const api = useApi();
  return (
    <Button size="sm" onClick={() => api.continueBot(role, CONTINUE_PROMPT).catch((e: unknown) => onError(String(e)))}>
      <Play size={12} />{" "}{t("Continue")}
    </Button>
  );
}

/** What the bot is on right now, and the controls to give it work. */
function Current({ role, live, running, tasks, onSetup, onError }: { role: Role; live: BotLive | undefined; running: boolean; tasks: BoardCard[]; onSetup?: () => void; onError: (e: string) => void }) {
  return (
    <Section title={t("Current task")} aside={<span className="text-xs text-ink-2">{running ? statusLabel(live) : "Nothing running"}</span>}>
      {live?.status === "blocked" && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-bad bg-bad-soft px-4 py-2.5 text-sm">
          <span className="flex-1 text-ink">{live.action ?? t("The last run failed.")}</span>
          {live.sessionId && !CODERS.includes(role) && <ContinueRun role={role} onError={onError} />}
          {onSetup && (
            <Button variant="outline" size="sm" onClick={onSetup}>
              <Settings2 size={12} />{" "}{t("Open setup")}
            </Button>
          )}
        </div>
      )}
      {live && <Approval role={role} live={live} onError={onError} />}
      {live?.lastText && <BotText text={live.lastText} className="rounded-xl border border-line bg-subtle px-3.5 py-3" />}
      {!running && <Start role={role} tasks={tasks} onError={onError} />}
    </Section>
  );
}

export function BotScreen({ role, live, cards, activity, history = [], now, onSetup }: BotScreenProps) {
  const api = useApi();
  const [def, setDef] = useState<BotDef | null>(null);
  const [trees, setTrees] = useState<Worktree[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.team().then((t) => setDef(t.find((d) => d.role === role) ?? null), (e: unknown) => setError(String(e)));
    api.worktrees().then(setTrees, (e: unknown) => setError(String(e)));
  }, [api, role]);
  useEffect(load, [load]);
  const panel = usePanel("bot-handoffs", 380, 280, 640);
  const status = live?.status ?? "idle";
  const running = status === "thinking" || status === "working" || status === "waiting_for_po" || status === "paused";
  const ready = cards.filter((c) => c.stage === "tasks" && c.holder === "po" && c.status === null);
  return (
    <main data-tour="bot" className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={ROLES[role].name} breadcrumb={t("team / {0}", role.replace("_", "-"))}>
        {running && <RunControls role={role} paused={status === "paused"} onError={setError} />}
        <Button variant="outline" size="sm" onClick={() => document.getElementById("bot-instructions")?.focus()}>
          <Pencil size={13} className="text-ink-2" />{" "}{t("Edit instructions")}
        </Button>
      </Toolbar>
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto">
          <Header role={role} live={live} def={def} activity={activity} />
          <div className="flex flex-col gap-[22px] px-6 py-5">
            <Current role={role} live={live} running={running} tasks={ready} onSetup={onSetup} onError={setError} />
            <Conversation said={history.filter((e) => e.bot === role)} now={now} />
            {def && <Settings def={def} onSaved={setDef} onError={setError} />}
            {def && <Tools def={def} />}
            {CODERS.includes(role) && <Worktrees role={role} list={trees} onRemoved={load} onError={setError} />}
          </div>
        </div>
        <aside style={{ width: panel.width }} className="relative shrink-0 border-l border-line">
          <Resizer panel={panel} edge="left" label={t("Resize handoffs")} />
          <div className="h-full overflow-y-auto">
            <Handoffs role={role} />
            <History role={role} activity={activity} now={now} />
  </div>
        </aside>
      </div>
    </main>
  );
}
