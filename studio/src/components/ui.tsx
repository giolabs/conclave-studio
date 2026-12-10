// Small pieces every screen shares, sized after the components in conclave-studio.pen.
import type { ReactNode } from "react";
import Markdown from "react-markdown";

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
