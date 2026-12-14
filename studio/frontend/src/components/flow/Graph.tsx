// The map of the team: one live card per bot and the routes work takes between them.
// Positions follow the "Handoff Flow · Live" frame of conclave-studio.pen (952 × 520). Routes are
// SVG and cards are HTML on one fixed-size stage that is scaled as a whole to fit its box.
import { firstLine } from "../../lib/notices";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type BotLive, type Bots, statusLabel } from "../../lib/bots";
import { type HandoffState, LEGEND_STATES, STATE_COLORS, STATE_LABELS, handoffState } from "../../lib/flow";
import { ROLES } from "../../lib/format";
import { useFlash, useReducedMotion } from "../../lib/motion";
import type { Activity, BotStatus, Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { fullness } from "../../lib/bots";
import { plural, t } from "../../lib/i18n";

export const VIEW_W = 952;
export const VIEW_H = 520;
const NODE_W = 188;
const NODE_H = 76;
const NODES: Record<Role, [number, number]> = {
  po: [382, 56],
  pm: [24, 236],
  tech_lead: [250, 236],
  backend: [512, 146],
  frontend: [512, 250],
  designer: [512, 354],
  qa: [740, 250],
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
/** How long the last note between two bots stays on its route. */
const BUBBLE_MS = 8000;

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

/** Lanes under the PO's card, one per coding bot, so the three elbows nest without crossing. */
const PO_LANES: Partial<Record<Role, [number, number]>> = { backend: [490, 0.3], frontend: [478, 0.55], designer: [466, 0.62] };

function fromPo(to: Role): Route {
  const [poX, poY] = NODES.po;
  const lane = PO_LANES[to];
  if (lane) return elbow([lane[0], poY + NODE_H], [lane[0], midY(to)], [NODES[to][0], midY(to)], lane[1]);
  const y = to === "pm" ? poY + 22 : poY + 50;
  const x = to === "pm" ? midX(to) : midX(to) + 14;
  return elbow([poX, y], [x, y], [x, NODES[to][1]], 0.8);
}

function toPo(from: Role): Route {
  const [poX, poY] = NODES.po;
  const left = midX(from) < poX;
  const x = left ? midX(from) - 14 : from === "qa" ? midX(from) : NODES[from][0] + NODE_W - 24;
  const y = left ? poY + 36 : poY + 30;
  return elbow([x, NODES[from][1]], [x, y], [left ? poX : poX + NODE_W, y], 0.3);
}

/** Between bots: side to side. Work flows on the upper lane, rework comes back on the lower one. */
function between(from: Role, to: Role): Route {
  const forward = NODES[from][0] < NODES[to][0];
  const shift = forward ? -8 : 8;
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

const pathOf = ([a, b, c, d]: Route["points"]) => `M ${a[0]} ${a[1]} C ${b[0]} ${b[1]} ${c[0]} ${c[1]} ${d[0]} ${d[1]}`;

function Chip({ at, text, state }: { at: Point; text: string; state: HandoffState }) {
  const w = text.length * 6.2 + 14;
  return (
    <g transform={`translate(${at[0] - w / 2} ${at[1] - 9})`}>
      <rect width={w} height={18} rx={9} fill="var(--bg-surface)" stroke={STATE_COLORS[state]} />
      <text x={w / 2} y={12.5} textAnchor="middle" fontSize={10} fontFamily="Geist Mono, ui-monospace, monospace" fill={STATE_COLORS[state]}>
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
  live: boolean;
  chip?: boolean;
}

function Edge({ from, to, activity, bots, flowing, live, chip = false }: EdgeProps) {
  const last = activity.find((a) => a.handoff.from === from && a.handoff.to === to);
  const tone = last ? handoffState(last, activity, bots) : "queued";
  const isLatest = last !== undefined && last === activity[0];
  const state = isLatest && flowing ? "flowing" : live ? "live" : isLatest ? "active" : "idle";
  const r = route(from, to);
  if (chip) return last && tone !== "queued" ? <Chip at={pointAt(r.points, r.label)} text={last.handoff.artifact} state={tone} /> : null;
  const d = pathOf(r.points);
  const end = r.points[3];
  return (
    <g>
      <path data-testid={`edge-${from}-${to}`} data-state={state} data-tone={tone} d={d} fill="none" strokeWidth={tone === "queued" && state !== "live" ? 1.25 : 2.25} stroke={STATE_COLORS[tone]} strokeLinecap="round" className={state === "flowing" ? "edge-flow" : state === "live" ? "edge-live" : ""} />
      <circle cx={end[0]} cy={end[1]} r={tone === "queued" ? 2.5 : 3.5} fill={STATE_COLORS[tone]} />
      {state === "flowing" && (
        // The handoff itself, travelling from sender to receiver once.
        <circle r={5} fill={STATE_COLORS[tone]} data-testid="packet">
          <animateMotion dur="1.2s" path={d} fill="freeze" />
        </circle>
      )}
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

const PILL: Record<BotStatus, string> = {
  idle: "bg-idle-soft text-ink-2",
  thinking: "bg-busy-soft text-busy",
  working: "bg-busy-soft text-busy",
  paused: "bg-idle-soft text-ink-2",
  blocked: "bg-bad-soft text-bad",
  waiting_for_po: "bg-needs-po-soft text-needs-po",
};

const BORDER: Record<BotStatus, string> = {
  idle: "border-line",
  thinking: "border-primary",
  working: "border-primary",
  paused: "border-line",
  blocked: "border-bad",
  waiting_for_po: "border-needs-po",
};

/** What a card says under the name: what the bot does now, or what it last worked on. */
function cardLine(role: Role, live: BotLive | undefined, activity: Activity[]): string {
  if (live?.action) return live.action;
  const last = activity.find((a) => a.handoff.to === role || a.handoff.from === role);
  if (last) return t("last: {0}", last.handoff.artifact);
  const said = live?.lastText ? firstLine(live.lastText) : "";
  return said ? t("done: {0}", said) : t("no work yet");
}

function Card({ role, bots, activity, pending, next }: { role: Role; bots: Bots; activity: Activity[]; pending: number; next?: string }) {
  const [x, y] = NODES[role];
  const live = bots[role];
  const status: BotStatus = role === "po" ? (pending ? "waiting_for_po" : "idle") : (live?.status ?? "idle");
  const label = role === "po" ? (pending ? plural(pending, "{0} decision pending", "{0} decisions pending") : t("Human")) : statusLabel(live);
  const line = role === "po" ? (pending ? t("decide in the inbox") : next ? t("next: {0}", next) : t("nothing waits for you")) : cardLine(role, live, activity);
  const full = fullness(live?.context);
  return (
    // Plain HTML over the SVG: WebKit draws positioned content inside <foreignObject> unscaled.
    <div style={{ left: x, top: y, width: NODE_W, height: NODE_H }} className="absolute">
      <div data-testid={`node-${role}`} data-live={isBusy(live) || undefined} className={`flex h-full flex-col justify-between rounded-xl border bg-surface px-3 py-2.5 ${BORDER[status]} ${role === "po" && pending ? "needs-po" : ""} ${isBusy(live) ? "node-live" : ""}`}>
        <div className="flex items-center gap-2">
          <Avatar role={role} size={22} status={role === "po" ? undefined : status} />
          <span className="truncate text-sm font-semibold text-ink">{ROLES[role].short}</span>
          <span className="flex-1" />
          <span className={`max-w-[90px] truncate rounded px-1.5 py-px text-2xs font-semibold ${PILL[status]}`} title={label}>{status === "idle" && role !== "po" ? t("Idle") : role === "po" ? (pending ? t("{0} for you", pending) : t("Human")) : STATUS_SHORT[status]}</span>
        </div>
        <span className="truncate font-mono text-2xs text-ink-2" title={line}>{line}</span>
        <span className="h-[3px] overflow-hidden rounded-full bg-hover">{full !== null && <span className={`block h-full rounded-full ${status === "waiting_for_po" ? "bg-needs-po" : "bg-primary"}`} style={{ width: `${Math.max(2, full * 100)}%` }} />}</span>
      </div>
    </div>
  );
}

const STATUS_SHORT: Record<BotStatus, string> = {
  idle: t("Idle"),
  thinking: t("Thinking"),
  working: t("Working"),
  paused: t("Paused"),
  blocked: t("Blocked"),
  waiting_for_po: t("Asks you"),
};

/** The last note one bot sent another, shown on its route for a few seconds. */
function Bubble({ activity }: { activity: Activity[] }) {
  const said = activity.find((a) => a.handoff.from !== "po" && a.handoff.note);
  const key = said ? `${said.handoff.artifact}@${said.handoff.at_ms}` : null;
  const showing = useFlash(key, BUBBLE_MS);
  if (!said || !showing) return null;
  const h = said.handoff;
  const at = pointAt(route(h.from, h.to).points, 0.5);
  const left = Math.min(VIEW_W - 200, Math.max(8, at[0] - 95));
  const top = Math.max(4, at[1] - 70);
  return (
    <div style={{ left, top, width: 190 }} className="absolute">
      <div role="status" data-testid="bot-bubble" className="bubble-in flex flex-col gap-0.5 rounded-lg border border-bad bg-surface px-2.5 py-1.5 shadow-sm">
        <span className="text-2xs font-semibold text-bad">{`${ROLES[h.from].short} → ${ROLES[h.to].short} · ${h.artifact}`}</span>
        <span className="line-clamp-2 text-2xs leading-[1.3] text-ink">{h.note}</span>
      </div>
    </div>
  );
}

function Legend() {
  return (
    <g transform={`translate(24 ${VIEW_H - 22})`}>
      {LEGEND_STATES.map((s, i) => (
        <g key={s} transform={`translate(${i * 120} 0)`}>
          <line x1={0} y1={6} x2={16} y2={6} stroke={STATE_COLORS[s]} strokeWidth={2.5} strokeLinecap="round" />
          <text x={22} y={10} fontSize={11} fill="var(--text-tertiary)">
            {STATE_LABELS[s]}
          </text>
        </g>
      ))}
    </g>
  );
}

export function Graph({ activity, bots, pending, next, className = "" }: { activity: Activity[]; bots: Bots; pending: number; next?: string; className?: string }) {
  const reduced = useReducedMotion();
  const latest = activity[0]?.handoff;
  const key = latest ? `${latest.from}>${latest.to}@${latest.at_ms}` : null;
  // The newest handoff travels its route when it happens; with Reduce Motion it is only highlighted.
  const flashing = useFlash(key, FLASH_MS);
  const work = liveWork(activity, bots);
  const isLive = (from: Role, to: Role) => work[to]?.handoff.from === from && from !== to;
  const [stage, scale] = useFitScale();
  const layer = { width: VIEW_W, height: VIEW_H };
  return (
    <div ref={stage} className={`relative overflow-hidden ${className}`} role="group" aria-label={t("Handoff graph")}>
      {/* One fixed-size stage, scaled as a whole, so cards, routes and dots keep their proportions at any window size. */}
      <div className="absolute top-1/2 left-1/2" style={{ ...layer, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <svg {...layer} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="absolute inset-0" aria-hidden>
          {EDGES.map(([from, to]) => (
            <Edge key={`${from}-${to}`} from={from} to={to} activity={activity} bots={bots} flowing={flashing && !reduced} live={isLive(from, to)} />
          ))}
        </svg>
        {(Object.keys(NODES) as Role[]).map((role) => (
          <Card key={role} role={role} bots={bots} activity={activity} pending={pending} next={next} />
        ))}
        <svg {...layer} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="pointer-events-none absolute inset-0" aria-hidden>
          {EDGES.map(([from, to]) => (
            <Edge key={`${from}-${to}`} from={from} to={to} activity={activity} bots={bots} flowing={false} live={false} chip />
          ))}
          <Legend />
        </svg>
        {!reduced && <Bubble activity={activity} />}
      </div>
    </div>
  );
}

/** The scale that fits the whole graph stage inside its box, like SVG's `meet`. */
function useFitScale(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setScale(Math.min(width / VIEW_W, height / VIEW_H));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, scale];
}
