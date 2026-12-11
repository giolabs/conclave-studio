// Who handed what to whom over time: one lane per member of the team, bars for when a bot
// worked, and a vertical link for each handoff, with the artifact it carried. The now line sits
// at the right edge and the picture moves as time passes.
import { useEffect, useState } from "react";
import type { Bots } from "../../lib/bots";
import { type HandoffState, STATE_COLORS, handoffKey, handoffState, workSpans } from "../../lib/flow";
import { ROLES, TEAM } from "../../lib/format";
import type { Activity, Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { Segmented } from "../ui";
import { t } from "../../lib/i18n";

export type TimeRange = "15m" | "1h" | "all";

const SPAN_MS: Record<Exclude<TimeRange, "all">, number> = { "15m": 15 * 60_000, "1h": 3_600_000 };
const LANE = 30;

/** The shortest range with at least one handoff in it, so the first look is never empty. */
export function firstRange(activity: Activity[], now: number): TimeRange {
  const newest = activity[0]?.handoff.at_ms;
  if (newest !== undefined && now - newest < SPAN_MS["15m"]) return "15m";
  if (newest !== undefined && now - newest < SPAN_MS["1h"]) return "1h";
  return "all";
}

/** Seconds tick while the screen is open, so the now line and live bars move. */
function useClock(start: number, live: boolean): number {
  const [now, setNow] = useState(start);
  useEffect(() => setNow(start), [start]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow((n) => n + 1000), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return now;
}

function window_(range: TimeRange, activity: Activity[], now: number): [number, number] {
  if (range !== "all") return [now - SPAN_MS[range], now];
  const oldest = activity[activity.length - 1]?.handoff.at_ms ?? now - SPAN_MS["1h"];
  return [Math.min(oldest, now - 60_000), now];
}

function tickLabels(range: TimeRange, from: number, now: number): string[] {
  if (range === "15m") return ["-15m", "-10m", "-5m", t("now")];
  if (range === "1h") return ["-60m", "-40m", "-20m", t("now")];
  const fmt = (ms: number) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return [fmt(from), fmt(from + (now - from) / 2), t("now")];
}

interface Props {
  activity: Activity[];
  bots: Bots;
  now: number;
  range: TimeRange;
  onRange: (r: TimeRange) => void;
  onOpen?: (id: string) => void;
}

function Link({ a, state, x, onOpen }: { a: Activity; state: HandoffState; x: number; onOpen?: (id: string) => void }) {
  const lanes = TEAM.indexOf(a.handoff.from);
  const lanet = TEAM.indexOf(a.handoff.to);
  const top = Math.min(lanes, lanet) * LANE + LANE / 2;
  const height = Math.abs(lanet - lanes) * LANE;
  const color = state === "queued" ? "var(--text-tertiary)" : STATE_COLORS[state];
  const right = x > 0.8;
  const isTask = a.handoff.artifact.includes(" · ");
  return (
    <div data-testid={`link-${a.handoff.from}-${a.handoff.to}`} className="absolute" style={{ left: `${x * 100}%`, top, height }}>
      <span className="absolute top-0 -left-px h-full w-[1.5px]" style={{ background: color }} />
      <span className="absolute -left-[3px] h-[6px] w-[6px] rounded-full border-[1.5px] bg-surface" style={{ borderColor: color, top: lanes < lanet ? -3 : height - 3 }} />
      <span className="absolute -left-1 h-2 w-2 rounded-full" style={{ background: color, top: lanes < lanet ? height - 4 : -4 }} />
      <button
        onClick={() => !isTask && onOpen?.(a.handoff.artifact)}
        title={`${ROLES[a.handoff.from].short} → ${ROLES[a.handoff.to].short}: ${a.title}`}
        className={`absolute rounded-md border bg-surface px-1.5 font-mono text-[9.5px] whitespace-nowrap ${right ? "right-[6px]" : "left-[6px]"}`}
        style={{ top: height / 2 - 8, borderColor: color, color }}
      >
        {a.handoff.artifact}
      </button>
    </div>
  );
}

export function Timeline({ activity, bots, now: start, range, onRange, onOpen }: Props) {
  const now = useClock(start, true);
  const [from, to] = window_(range, activity, now);
  const x = (ms: number) => Math.min(1, Math.max(0, (ms - from) / (to - from)));
  const shown = activity.filter((a) => a.handoff.at_ms >= from && a.handoff.from !== a.handoff.to);
  const spans = workSpans(activity, bots, now).filter((s) => s.to >= from);
  const ticks = tickLabels(range, from, now);
  return (
    <section aria-label={t("Interaction")} className="flex flex-col gap-2.5 border-t border-line px-6 py-3.5">
      <div className="flex items-center gap-2">
        <h2 className="text-[13px] font-semibold text-ink">{t("Interaction")}</h2>
        <span className="text-[11.5px] text-ink-3">{t("who handed what to whom")}</span>
        <span className="flex-1" />
        <Segmented label={t("Time range")} value={range} onChange={onRange} options={[["15m", "15m"], ["1h", "1h"], ["all", t("Sprint")]]} />
      </div>
      <div className="flex gap-2">
        <div className="flex w-[120px] shrink-0 flex-col">
          {TEAM.map((role) => (
            <span key={role} className="flex items-center gap-2 text-[11.5px] text-ink-2" style={{ height: LANE }}>
              <Avatar role={role} size={18} /> {ROLES[role].short}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 overflow-hidden" style={{ height: TEAM.length * LANE }} data-testid="lanes">
          {TEAM.map((role, i) => i % 2 === 0 && <span key={role} className="absolute inset-x-0 bg-subtle" style={{ top: i * LANE, height: LANE }} />)}
          {spans.map((s) => (
            <span
              key={`${s.role}-${s.from}`}
              data-testid={`span-${s.role}`}
              data-live={s.live || undefined}
              className={`absolute h-2 rounded-full ${s.live ? "span-live" : ""}`}
              style={{ left: `${x(s.from) * 100}%`, width: `max(4px, ${(x(s.to) - x(s.from)) * 100}%)`, top: TEAM.indexOf(s.role as Role) * LANE + LANE / 2 - 4, background: ROLES[s.role].color, opacity: s.live ? 0.9 : 0.35 }}
            />
          ))}
          {shown.map((a) => (
            <Link key={handoffKey(a)} a={a} state={handoffState(a, activity, bots)} x={x(a.handoff.at_ms)} onOpen={onOpen} />
          ))}
          <span className="absolute top-0 right-0 h-full w-[1.5px] bg-accent" data-testid="now-line" />
        </div>
      </div>
      <div className="flex justify-between pl-[128px] font-mono text-[10px] text-ink-3">
        {ticks.map((label, i) => (
          <span key={label + i} className={i === ticks.length - 1 ? "text-accent" : ""}>{label}</span>
        ))}
      </div>
      {shown.length === 0 && <p className="text-[11.5px] text-ink-3">{t("No handoffs in this range.")}</p>}
    </section>
  );
}
