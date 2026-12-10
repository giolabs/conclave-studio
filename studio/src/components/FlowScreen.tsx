import type { Bots } from "../lib/bots";
import { ROLES, STATUS_LABELS, activityVerb, ago } from "../lib/format";
import { useFlash, useReducedMotion } from "../lib/motion";
import type { Activity, Role } from "../lib/types";
import { Avatar } from "./Avatar";
import { Toolbar } from "./Toolbar";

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

function center(role: Role): [number, number] {
  const [x, y] = NODES[role];
  return [x + NODE_W / 2, y + NODE_H / 2];
}

/** A curve between two nodes, bowed to one side so A → B and B → A don't overlap. */
function path(from: Role, to: Role): string {
  const [x1, y1] = center(from);
  const [x2, y2] = center(to);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const bow = 0.18;
  const cx = mx - (y2 - y1) * bow;
  const cy = my + (x2 - x1) * bow;
  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
}

function Graph({ activity, bots }: { activity: Activity[]; bots: Bots }) {
  const reduced = useReducedMotion();
  const latest = activity[0]?.handoff;
  const key = latest ? `${latest.from}>${latest.to}@${latest.at_ms}` : null;
  // The newest handoff's edge flows for a moment when it happens; with Reduce Motion it is
  // only highlighted.
  const flashing = useFlash(key, FLASH_MS);
  return (
    <svg viewBox="0 0 972 460" className="h-[460px] w-full shrink-0 bg-subtle" role="img" aria-label="Handoff graph">
      {EDGES.map(([from, to]) => {
        const isLatest = latest?.from === from && latest?.to === to;
        const state = isLatest ? (flashing && !reduced ? "flowing" : "active") : "idle";
        return (
          <path
            key={`${from}-${to}`}
            data-testid={`edge-${from}-${to}`}
            data-state={state}
            d={path(from, to)}
            fill="none"
            strokeWidth={isLatest ? 2 : 1.25}
            stroke="var(--border-strong)"
            className={state === "flowing" ? "edge-flow" : state === "active" ? "edge-active" : ""}
          />
        );
      })}
      {(Object.keys(NODES) as Role[]).map((role) => {
        const [x, y] = NODES[role];
        const live = bots[role];
        const status = live?.status ?? "idle";
        return (
          <foreignObject key={role} x={x} y={y} width={NODE_W} height={NODE_H}>
            <div className={`flex h-full items-center gap-2.5 rounded-xl border bg-surface px-2.5 ${status === "waiting_for_po" ? "border-needs-po" : status === "blocked" ? "border-bad" : "border-line-strong"}`}>
              <Avatar role={role} size={28} status={role === "po" ? undefined : status} />
              <div className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold text-ink">{ROLES[role].name}</span>
                <span className="truncate text-[11px] text-ink-2">{role === "po" ? "Human" : (live?.action ?? STATUS_LABELS[status])}</span>
              </div>
            </div>
          </foreignObject>
        );
      })}
    </svg>
  );
}

function Log({ activity, now }: { activity: Activity[]; now: number }) {
  return (
    <table className="w-full text-left text-xs">
      <thead className="border-b border-line bg-toolbar text-[11px] text-ink-3">
        <tr>
          <th className="py-2.5 pl-6 font-semibold">Time</th>
          <th className="font-semibold">Route</th>
          <th className="font-semibold">Artifact</th>
          <th className="pr-6 font-semibold">What</th>
        </tr>
      </thead>
      <tbody>
        {activity.map((a) => (
          <tr key={`${a.handoff.artifact}-${a.handoff.at_ms}`} className="border-b border-line">
            <td className="py-2 pl-6 font-mono text-[11px] text-ink-3">{ago(a.handoff.at_ms, now)}</td>
            <td>
              <span className="flex items-center gap-1">
                <Avatar role={a.handoff.from} size={18} /> → <Avatar role={a.handoff.to} size={18} />
              </span>
            </td>
            <td className="font-mono text-[11px]">{a.handoff.artifact}</td>
            <td className="pr-6 text-ink-2">
              {ROLES[a.handoff.from].name} {activityVerb(a)}
              {a.title ? ` · ${a.title}` : ""}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FlowScreen({ activity, bots, now, repo }: { activity: Activity[]; bots: Bots; now: number; repo: string }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title="Handoff flow" breadcrumb={repo} />
      <Graph activity={activity} bots={bots} />
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
        {activity.length === 0 ? <p className="px-6 py-6 text-xs text-ink-3">No handoffs yet.</p> : <Log activity={activity} now={now} />}
      </div>
    </main>
  );
}
