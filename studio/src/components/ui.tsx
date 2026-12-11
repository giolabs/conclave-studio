// Small pieces every screen shares, sized after the components in conclave-studio.pen.
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import { type ContextUse, type PlanLimit, fullness, tokens } from "../lib/bots";
import { t } from "../lib/i18n";

export type Tone = "needs-po" | "bad" | "busy" | "ok" | "idle";

const TONES: Record<Tone, string> = {
  "needs-po": "bg-needs-po-soft text-needs-po",
  bad: "bg-bad-soft text-bad",
  busy: "bg-busy-soft text-busy",
  ok: "bg-ok-soft text-ok",
  idle: "bg-idle-soft text-ink-2",
};

export function Pill({ tone, children, mono = false }: { tone: Tone; children: ReactNode; mono?: boolean }) {
  return <span className={`inline-flex w-fit shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${mono ? "font-mono" : ""} ${TONES[tone]}`}>{children}</span>;
}

/** 28px buttons: `button` is the bordered one, `primary` the accent one. */
export const button = "flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[9px] border border-line-strong bg-surface px-[11px] text-[12.5px] font-medium text-ink hover:border-ink-3 disabled:opacity-50";
export const primary = "flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-accent px-[11px] text-[12.5px] font-semibold text-on-accent hover:brightness-110 disabled:opacity-50";

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex h-7 shrink-0 items-center rounded-[10px] bg-hover p-0.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={`h-full rounded-[7px] border px-2.5 text-xs ${value === v ? "border-line bg-surface font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A section title with an optional note on the right, over a hairline. */
export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-line pb-2">
      <h2 className="flex-1 text-[13px] font-semibold text-ink">{title}</h2>
      {children}
    </div>
  );
}

/** A bot's words, which arrive as markdown. react-markdown renders no raw HTML, so they can't inject script. */
export function BotText({ text, className = "", testId }: { text: string; className?: string; testId?: string }) {
  return (
    <div data-testid={testId} className={`prose-doc prose-bot ${className}`}>
      <Markdown>{text}</Markdown>
    </div>
  );
}

/** From this much of the window on, the meter warns: the runtime will soon compact or stop. */
const WARN_AT = 0.7;
const FULL_AT = 0.9;

function meterColor(full: number | null): string {
  if (full === null || full < WARN_AT) return "bg-busy";
  return full < FULL_AT ? "bg-pulse" : "bg-bad";
}

/** "21k / 200k · 11%": what a bot's conversation occupies in its model's context window. */
export function contextLabel(c: ContextUse | undefined, empty = t("No run yet")): string {
  if (!c || (c.used === null && c.window === null)) return empty;
  if (c.used === null) return t("{0} window", tokens(c.window ?? 0));
  const full = fullness(c);
  return full === null ? t("{0} tokens", tokens(c.used)) : `${tokens(c.used)} / ${tokens(c.window ?? 0)} · ${Math.round(full * 100)}%`;
}

/** A context window gauge. Without numbers it shows an empty track. */
export function ContextMeter({ context, label = t("Context window"), empty, className = "" }: { context: ContextUse | undefined; label?: string; empty?: string; className?: string }) {
  const full = fullness(context);
  return (
    <div className={`flex flex-col gap-1 ${className}`} data-testid="context-meter">
      <div className="flex items-baseline gap-2 text-[11px]">
        <span className="min-w-0 flex-1 truncate text-ink-2">{label}</span>
        <span className="font-mono text-[10.5px] text-ink-3">{contextLabel(context, empty)}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={full === null ? undefined : Math.round(full * 100)} className="h-1 overflow-hidden rounded-full bg-hover">
        {full !== null && <div className={`h-full rounded-full ${meterColor(full)}`} style={{ width: `${Math.max(2, full * 100)}%` }} />}
      </div>
    </div>
  );
}

const WINDOW_NAMES: Record<string, string> = { five_hour: t("5-hour limit"), seven_day: t("Weekly limit"), seven_day_opus: t("Weekly Opus limit"), seven_day_sonnet: t("Weekly Sonnet limit"), overage: t("Extra usage"), plan: t("Plan limit") };

/** "5-hour limit" for `five_hour`; an unknown window keeps the runtime's own name. */
export function windowName(window: string): string {
  return WINDOW_NAMES[window] ?? window.replaceAll("_", " ");
}

/** "resets 3:10 PM" within a day, "resets Mon 3:10 PM" further out. */
function resetLabel(resetsAt: number | null, now: number): string | null {
  if (resetsAt === null || resetsAt <= now) return null;
  const at = new Date(resetsAt);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return resetsAt - now < 86_400_000 ? t("resets {0}", time) : t("resets {0}", `${at.toLocaleDateString([], { weekday: "short" })} ${time}`);
}

const LIMIT_WORDS = { allowed: "OK", warning: t("Close to the limit"), rejected: t("Limit reached") };
const LIMIT_COLORS = { allowed: "bg-busy", warning: "bg-pulse", rejected: "bg-bad" };

/** One plan limit of the signed-in account: how much is used and when it resets. */
export function PlanMeter({ window, limit, now }: { window: string; limit: PlanLimit; now: number }) {
  const name = windowName(window);
  const used = limit.percent === null ? LIMIT_WORDS[limit.status] : `${Math.round(limit.percent)}%`;
  const reset = resetLabel(limit.resetsAt, now);
  // Without a percentage only a reached limit has a known fill.
  const fill = limit.percent ?? (limit.status === "rejected" ? 100 : null);
  return (
    <div className="flex flex-col gap-1" data-testid={`plan-${window}`}>
      <div className="flex items-baseline gap-2 text-[11px]">
        <span className="min-w-0 flex-1 truncate text-ink-3">{name}</span>
        <span className="font-mono text-[10.5px] text-ink-3">{reset ? `${used} · ${reset}` : used}</span>
      </div>
      <div role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill === null ? undefined : Math.round(fill)} className="h-1 overflow-hidden rounded-full bg-hover">
        {fill !== null && <div className={`h-full rounded-full ${LIMIT_COLORS[limit.status]}`} style={{ width: `${Math.max(2, fill)}%` }} />}
      </div>
    </div>
  );
}
