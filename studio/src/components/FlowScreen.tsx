import { ArrowRight, ArrowUpRight, Pause } from "lucide-react";
import { useState } from "react";
import { type BotLive, type Bots, statusLabel } from "../lib/bots";
import { type HandoffState, STATE_COLORS, STATE_LABELS, STATE_TONES, handoffKey, handoffState, logLabel } from "../lib/flow";
import { ROLES, STAGE_LABELS, activityVerb, ago } from "../lib/format";
import { useFlash, useReducedMotion } from "../lib/motion";
import type { Activity, BotStatus, Role } from "../lib/types";
import { Avatar } from "./Avatar";
import { Toolbar } from "./Toolbar";
import { BotText, ContextMeter, Pill, Segmented, button, primary } from "./ui";
import { plural, t } from "../lib/i18n";

// Node positions from the Handoff flow frame of conclave-studio.pen (972 × 460 graph area).
const NODE_W = 156;
const NODE_H = 56;
const NODES: Record<Role, [number, number]> = {
  po: [408, 32],
  pm: [48, 262],
  tech_lead: [286, 262],
  backend: [524, 162],
  frontend: [524, 262],
  designer: [524, 362],
  qa: [762, 262],
};

/** Every route the pipeline uses (pipeline/mod.rs), sender → receiver. */
export const EDGES: [Role, Role][] = [
  ["po", "pm"],
  ["pm", "tech_lead"],
  ["tech_lead", "po"],
  ["po", "tech_lead"],
  ["po", "backend"],
  ["po", "frontend"],
  ["po", "designer"],
  ["backend", "qa"],
  ["frontend", "qa"],
  ["designer", "qa"],
  ["qa", "po"],
  ["qa", "backend"],
  ["qa", "frontend"],
  ["qa", "designer"],
];

const FLASH_MS = 1600;
const LEGEND: HandoffState[] = ["active", "needs_po", "blocked", "accepted", "queued"];
const DAY_MS = 86_400_000;

type Point = [number, number];

interface Route {
  /** Start, two control points and end of a cubic curve. */
  points: [Point, Point, Point, Point];
  /** Where along the curve (0 to 1) the artifact chip sits. */
  label: number;
}

const midX = (r: Role) => NODES[r][0] + NODE_W / 2;
const midY = (r: Role) => NODES[r][1] + NODE_H / 2;
const elbow = (from: Point, corner: Point, to: Point, label: number): Route => ({ points: [from, corner, corner, to], label });

/**
 * Lanes under the PO's node, one per coding bot, so the three elbows nest without crossing:
 * the lane's x, and where its chip sits so it lands in the gap above the bot's row.
 */
const PO_LANES: Partial<Record<Role, [number, number]>> = { backend: [498, 0.14], frontend: [486, 0.37], designer: [474, 0.45] };

/** From the PO: down a lane into a coding bot's left side, or out of the left side to PM and Tech Lead. */
function fromPo(to: Role): Route {
  const [poX, poY] = NODES.po;
  const lane = PO_LANES[to];
  if (lane) return elbow([lane[0], poY + NODE_H], [lane[0], midY(to)], [NODES[to][0], midY(to)], lane[1]);
  const y = to === "pm" ? poY + 20 : poY + 44;
  const x = to === "pm" ? midX(to) : midX(to) + 12;
  return elbow([poX, y], [x, y], [x, NODES[to][1]], 0.8);
}

/** To the PO: up from the sender's top into the PO's nearest side. */
function toPo(from: Role): Route {
  const [poX, poY] = NODES.po;
  const left = midX(from) < poX;
  const x = left ? midX(from) - 12 : midX(from);
  const y = left ? poY + 32 : poY + 28;
  return elbow([x, NODES[from][1]], [x, y], [left ? poX : poX + NODE_W, y], 0.3);
}

/** Between bots: side to side. Work flows on the upper lane, rework comes back on the lower one. */
function between(from: Role, to: Role): Route {
  const forward = NODES[from][0] < NODES[to][0];
  const shift = forward ? -7 : 7;
  const start: Point = [NODES[from][0] + (forward ? NODE_W : 0), midY(from) + shift];
  const end: Point = [NODES[to][0] + (forward ? 0 : NODE_W), midY(to) + shift];
  const x = (start[0] + end[0]) / 2;
  return { points: [start, [x, start[1]], [x, end[1]], end], label: 0.5 };
}

function route(from: Role, to: Role): Route {
  if (from === "po") return fromPo(to);
  if (to === "po") return toPo(from);
  return between(from, to);
}

function pointAt([a, b, c, d]: Route["points"], t: number): Point {
  const u = 1 - t;
  const at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
}

/** The artifact riding an edge, as a chip on the curve. */
function EdgeLabel({ at, text, state }: { at: [number, number]; text: string; state: HandoffState }) {
  const w = text.length * 6.4 + 12;
  return (
    <g transform={`translate(${at[0] - w / 2} ${at[1] - 9})`}>
      <rect width={w} height={18} rx={4} fill="var(--chip)" stroke={STATE_COLORS[state]} />
      <text x={w / 2} y={12.5} textAnchor="middle" fontSize={10.5} fontFamily="Geist Mono, ui-monospace, monospace" fill="var(--text-primary)">
        {text}
      </text>
    </g>
  );
}

interface EdgeProps {
  from: Role;
  to: Role;
  activity: Activity[];
  bots: Bots;
  flowing: boolean;
  /** The bot at the end of this edge is working on what came in by it. */
  live?: boolean;
  /** Draw the artifact chip instead of the line, so chips end up above the nodes. */
  chip?: boolean;
}

function Edge({ from, to, activity, bots, flowing, live = false, chip = false }: EdgeProps) {
  const last = activity.find((a) => a.handoff.from === from && a.handoff.to === to);
  const tone = last ? handoffState(last, activity, bots) : "queued";
  const isLatest = last !== undefined && last === activity[0];
  const state = isLatest && flowing ? "flowing" : live ? "live" : isLatest ? "active" : "idle";
  const { points, label } = route(from, to);
  const [a, b, c, end] = points;
  if (chip) return last && tone !== "queued" ? <EdgeLabel at={pointAt(points, label)} text={last.handoff.artifact} state={tone} /> : null;
  const d = `M ${a[0]} ${a[1]} C ${b[0]} ${b[1]} ${c[0]} ${c[1]} ${end[0]} ${end[1]}`;
  return (
    <g>
      <path
        data-testid={`edge-${from}-${to}`}
        data-state={state}
        data-tone={tone}
        d={d}
        fill="none"
        strokeWidth={tone === "queued" && state !== "live" ? 1.25 : 2}
        stroke={STATE_COLORS[tone]}
        strokeLinecap="round"
        className={state === "flowing" ? "edge-flow" : state === "live" ? "edge-live" : ""}
      />
      {/* The port where the handoff lands, which also tells the direction. */}
      <circle cx={end[0]} cy={end[1]} r={tone === "queued" ? 2.5 : 3.5} fill={STATE_COLORS[tone]} />
    </g>
  );
}

const isBusy = (live: BotLive | undefined) => live?.status === "thinking" || live?.status === "working";

/** The handoff each working bot is on: the newest one that reached it. */
function liveWork(activity: Activity[], bots: Bots): Partial<Record<Role, Activity>> {
  const work: Partial<Record<Role, Activity>> = {};
  for (const role of Object.keys(bots) as Role[]) {
    const current = isBusy(bots[role]) ? activity.find((a) => a.handoff.to === role) : undefined;
    if (current) work[role] = current;
  }
  return work;
}

function nodeTone(status: BotStatus): { border: string; text: string } {
  if (status === "waiting_for_po") return { border: "border-needs-po", text: "text-needs-po" };
  if (status === "blocked") return { border: "border-bad", text: "text-bad" };
  if (status === "thinking" || status === "working") return { border: "border-line-strong", text: "text-busy" };
  return { border: "border-line-strong", text: "text-ink-2" };
}

function Node({ role, bots, pending }: { role: Role; bots: Bots; pending: number }) {
  const [x, y] = NODES[role];
  const live = bots[role];
  const tone = role === "po" ? { border: pending ? "border-needs-po" : "border-line-strong", text: pending ? "text-needs-po" : "text-ink-2" } : nodeTone(live?.status ?? "idle");
  const label = role !== "po" ? statusLabel(live) : pending ? plural(pending, "{0} decision pending", "{0} decisions pending") : t("Human");
  return (
    <foreignObject x={x} y={y} width={NODE_W} height={NODE_H}>
      <div className={`flex h-full items-center gap-2 rounded-xl border bg-surface px-2 ${tone.border} ${role === "po" && pending ? "needs-po" : ""} ${isBusy(live) ? "node-live" : ""}`} data-live={isBusy(live) || undefined} data-testid={`node-${role}`}>
        <Avatar role={role} size={28} status={role === "po" ? undefined : (live?.status ?? "idle")} />
        <div className="flex min-w-0 flex-col gap-px">
          <span className="text-xs font-semibold text-ink">{ROLES[role].name}</span>
          <span className={`truncate text-[11px] ${tone.text}`}>{label}</span>
        </div>
      </div>
    </foreignObject>
  );
}

function Legend() {
  return (
    <g transform="translate(24 428)">
      {LEGEND.map((s, i) => (
        <g key={s} transform={`translate(${i * 118} 0)`}>
          <line x1={0} y1={6} x2={16} y2={6} stroke={STATE_COLORS[s]} strokeWidth={2} strokeLinecap="round" />
          <text x={22} y={10} fontSize={11} fill="var(--text-secondary)">
            {STATE_LABELS[s]}
          </text>
        </g>
      ))}
    </g>
  );
}

function Graph({ activity, bots, pending }: { activity: Activity[]; bots: Bots; pending: number }) {
  const reduced = useReducedMotion();
  const latest = activity[0]?.handoff;
  const key = latest ? `${latest.from}>${latest.to}@${latest.at_ms}` : null;
  // The newest handoff's edge flows for a moment when it happens; with Reduce Motion it is
  // only highlighted.
  const flashing = useFlash(key, FLASH_MS);
  const work = liveWork(activity, bots);
  const isLive = (from: Role, to: Role) => work[to]?.handoff.from === from && from !== to;
  return (
    <svg viewBox="0 0 972 460" className="h-[460px] w-full shrink-0 bg-subtle" role="img" aria-label={t("Handoff graph")}>
      {EDGES.map(([from, to]) => (
        <Edge key={`${from}-${to}`} from={from} to={to} activity={activity} bots={bots} flowing={flashing && !reduced} live={isLive(from, to)} />
      ))}
      {(Object.keys(NODES) as Role[]).map((role) => (
        <Node key={role} role={role} bots={bots} pending={pending} />
      ))}
      {EDGES.map(([from, to]) => (
        <Edge key={`${from}-${to}`} from={from} to={to} activity={activity} bots={bots} flowing={false} chip />
      ))}
      <Legend />
    </svg>
  );
}

interface LogProps {
  activity: Activity[];
  all: Activity[];
  bots: Bots;
  now: number;
  selected: Activity | undefined;
  onSelect: (a: Activity) => void;
}

function Log({ activity, all, bots, now, selected, onSelect }: LogProps) {
  const th = "h-[34px] font-semibold";
  return (
    <table className="w-full table-fixed text-left text-xs">
      <thead className="sticky top-0 border-b border-line bg-toolbar text-[11px] text-ink-3 backdrop-blur">
        <tr>
          <th className={`${th} w-[76px] pl-6`}>{t("Time")}</th>
          <th className={`${th} w-[84px]`}>{t("From → To")}</th>
          <th className={`${th} w-[124px]`}>{t("Artifact")}</th>
          <th className={th}>{t("Handed off")}</th>
          <th className={`${th} w-[132px] pr-6`}>{t("State")}</th>
        </tr>
      </thead>
      <tbody>
        {activity.map((a) => {
          const state = handoffState(a, all, bots);
          return (
            <tr key={handoffKey(a)} onClick={() => onSelect(a)} aria-selected={a === selected} className={`h-9 cursor-pointer border-b border-line ${a === selected ? "bg-accent-soft" : "hover:bg-hover"}`}>
              <td className="pl-6 font-mono text-[11px] text-ink-3">{ago(a.handoff.at_ms, now)}</td>
              <td>
                <span className="flex items-center gap-1 text-ink-3">
                  <Avatar role={a.handoff.from} size={18} /> <ArrowRight size={11} /> <Avatar role={a.handoff.to} size={18} />
                </span>
              </td>
              <td className="truncate font-mono text-[11px] font-semibold text-ink">{a.handoff.artifact}</td>
              <td className="truncate text-ink-2">
                {ROLES[a.handoff.from].name} {activityVerb(a)}
                {a.title ? ` · ${a.title}` : ""}
              </td>
              <td className="pr-6">
                <Pill tone={STATE_TONES[state]}>{logLabel(state)}</Pill>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex border-b border-line py-[7px] text-xs">
      <dt className="w-[92px] shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink">{children}</dd>
    </div>
  );
}

const SHOWN: BotStatus[] = ["thinking", "working", "waiting_for_po", "blocked", "paused"];
const TAIL = 280;

/** What the team is doing right now, from the bot events: who works, on what, and its words as they come. */
function LiveNow({ activity, bots }: { activity: Activity[]; bots: Bots }) {
  const rows = (Object.entries(bots) as [Role, BotLive][]).filter(([, b]) => SHOWN.includes(b.status));
  return (
    <section aria-label={t("Live now")} className="flex flex-col gap-3 border-b border-line px-4 py-4">
      <h2 className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-3">
        <span className={`h-1.5 w-1.5 rounded-full ${rows.length ? "busy-dot bg-busy" : "bg-idle"}`} />{" "}{t("Live now")}
      </h2>
      {rows.length === 0 && <p className="text-xs leading-[1.45] text-ink-3">{t("Nobody is working. Send an idea or assign a task and you will see it move here.")}</p>}
      {rows.map(([role, b]) => {
        const task = activity.find((a) => a.handoff.to === role);
        const words = b.streaming || b.lastText || "";
        return (
          <div key={role} data-testid={`live-${role}`} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-xs">
              <Avatar role={role} size={22} status={b.status} />
              <span className="font-medium text-ink">{ROLES[role].name}</span>
              <span className={`min-w-0 flex-1 truncate text-right text-[11px] ${nodeTone(b.status).text}`}>{statusLabel(b)}</span>
            </div>
            {task && isBusy(b) && (
              <p className="truncate text-[11px] text-ink-2">
                <span className="font-mono font-semibold text-ink">{task.handoff.artifact}</span> {task.title}
              </p>
            )}
            {b.context && <ContextMeter context={b.context} />}
            {words && <BotText text={words.length > TAIL ? `…${words.slice(-TAIL)}` : words} className={`rounded-[9px] border border-line bg-subtle px-2.5 py-2 text-ink-2 ${b.streaming ? "caret" : ""}`} />}
          </div>
        );
      })}
    </section>
  );
}

interface InspectorProps {
  item: Activity | undefined;
  state: HandoffState | undefined;
  now: number;
  onOpen?: (id: string) => void;
  onInbox?: () => void;
}

/** The right rail: everything Studio knows about the handoff picked in the log. */
function Inspector({ item, state, now, onOpen, onInbox }: InspectorProps) {
  if (!item || !state) {
    return <section aria-label={t("Selected handoff")} className="px-4 py-4 text-xs text-ink-3">{t("Pick a handoff in the log to see its details.")}</section>;
  }
  const h = item.handoff;
  // Tasks ("SPEC-0002 · T1") have no document of their own.
  const isDocument = !h.artifact.includes(" · ");
  return (
    <section aria-label={t("Selected handoff")} className="flex flex-col gap-3.5 px-4 py-4">
      <h2 className="text-[11px] font-semibold text-ink-3">{t("Selected handoff")}</h2>
      <div className="flex items-center gap-2 text-xs font-medium text-ink">
        <Avatar role={h.from} size={22} /> {ROLES[h.from].name} <ArrowRight size={12} className="text-ink-3" /> <Avatar role={h.to} size={22} /> {ROLES[h.to].name}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold text-ink">{h.artifact}</span>
          <Pill tone={STATE_TONES[state]}>{logLabel(state)}</Pill>
        </div>
        <p className="text-[15px] leading-[1.3] font-semibold text-ink">{item.title}</p>
        {h.note && <p className="text-xs leading-[1.45] text-ink-2">{h.note}</p>}
      </div>
      <dl className="border-t border-line">
        <Fact label={t("Sent")}>{`${ago(h.at_ms, now)}${ago(h.at_ms, now) === "now" ? "" : " ago"} · ${new Date(h.at_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}</Fact>
        <Fact label={t("Stage")}>{STAGE_LABELS[h.stage]}</Fact>
        <Fact label={t("What")}>{`${ROLES[h.from].name} ${activityVerb(item)}`}</Fact>
      </dl>
      <div className="flex gap-2">
        {state === "needs_po" && onInbox && (
          <button className={primary} onClick={onInbox}>
            {t("Decide in inbox")}
          </button>
        )}
        {isDocument && onOpen && (
          <button className={button} onClick={() => onOpen(h.artifact)}>
            {t("Open document")}{" "}<ArrowUpRight size={12} />
          </button>
        )}
      </div>
    </section>
  );
}

export interface FlowScreenProps {
  activity: Activity[];
  bots: Bots;
  now: number;
  repo: string;
  /** Decisions waiting in the inbox, shown on the PO's node. */
  pending?: number;
  onOpen?: (id: string) => void;
  onInbox?: () => void;
  onPauseAll?: (paused: boolean) => void;
}

type Range = "all" | "day";

export function FlowScreen({ activity, bots, now, repo, pending = 0, onOpen, onInbox, onPauseAll }: FlowScreenProps) {
  const [range, setRange] = useState<Range>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const rows = range === "day" ? activity.filter((a) => now - a.handoff.at_ms < DAY_MS) : activity;
  const selected = rows.find((a) => handoffKey(a) === picked) ?? rows[0];
  const working = Object.values(bots).filter(isBusy).length;
  const running = Object.values(bots).some((b) => b && ["thinking", "working", "waiting_for_po"].includes(b.status));
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Handoff flow")} breadcrumb={repo}>
        <Pill tone={working ? "busy" : "idle"}>{working ? t("Live · {0} working", working) : t("Live · idle")}</Pill>
        <Segmented label={t("Range")} value={range} onChange={setRange} options={[["all", t("All")], ["day", t("Last 24h")]]} />
        {onPauseAll && (
          <button className={button} disabled={!running} onClick={() => onPauseAll(true)}>
            <Pause size={13} className="text-ink-2" />{" "}{t("Pause bots")}
          </button>
        )}
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <Graph activity={activity} bots={bots} pending={pending} />
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
            {rows.length === 0 ? <p className="px-6 py-6 text-xs text-ink-3">{t("No handoffs yet.")}</p> : <Log activity={rows} all={activity} bots={bots} now={now} selected={selected} onSelect={(a) => setPicked(handoffKey(a))} />}
          </div>
        </div>
        <aside className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-l border-line">
          <LiveNow activity={activity} bots={bots} />
          <Inspector item={selected} state={selected && handoffState(selected, activity, bots)} now={now} onOpen={onOpen} onInbox={onInbox} />
        </aside>
      </div>
    </main>
  );
}
