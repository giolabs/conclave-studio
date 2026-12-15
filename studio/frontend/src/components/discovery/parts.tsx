import { ArrowRight, Check, LoaderCircle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DESIGN_STEP, STEPS } from "../../lib/discovery";
import { t } from "../../lib/i18n";
import { graphiteEnabled } from "../graphite/TitleBar";

/** Map, Idea, the six phases, Design and Screens. Steps before `step` are done. */
export function DiscoveryStepper({ step, phasesOnly = false, selectingModels = false }: { step: number; phasesOnly?: boolean; selectingModels?: boolean }) {
  // Past the plan, done steps show only their check so the row fits on one line.
  const crowded = !phasesOnly && step > STEPS.length - 3;
  const first = phasesOnly ? 1 : 0;
  const steps = phasesOnly ? STEPS.slice(first, DESIGN_STEP) : STEPS;
  const levels = phasesOnly ? [...steps.slice(0, 1), t("Models"), ...steps.slice(1)] : steps;
  return (
    <ol aria-label={t("Discovery steps")} className="flex flex-wrap items-center justify-center gap-1">
      {levels.map((label, index) => {
        const shownStep = phasesOnly && step >= 2 && !selectingModels ? step + 1 : step;
        const i = index + first;
        const state = i < shownStep ? "done" : i === shownStep ? "current" : "todo";
        return (
          <li key={label} title={label} aria-current={state === "current" ? "step" : undefined} data-state={state} className="flex items-center gap-1">
            {index > 0 && <span className="h-px w-3 bg-line-strong" />}
            <span className={`flex h-[34px] items-center gap-2 rounded-full py-1.5 pr-2.5 pl-1.5 ${state === "current" ? "bg-primary-soft" : ""}`}>
              <span className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-2xs font-semibold ${state === "todo" ? "border border-line bg-surface text-ink-3" : "bg-primary text-primary-foreground"}`}>
                {state === "done" ? <Check size={12} /> : index + 1}
              </span>
              <span className={`text-[13px] ${state === "current" ? "font-semibold text-primary-text" : state === "done" ? (crowded ? "sr-only" : "font-medium text-ink") : "font-medium text-ink-3"}`}>{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const TONES = {
  ok: "bg-ok-soft text-ok",
  partial: "bg-busy-soft text-busy",
  bad: "bg-bad-soft text-bad",
  idle: "bg-idle-soft text-ink-2",
  primary: "bg-primary-soft text-primary-text",
  po: "bg-needs-po-soft text-needs-po",
};

export function Pill({ tone, icon: Icon, children }: { tone: keyof typeof TONES; icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {Icon && <Icon size={12} />}
      {children}
    </span>
  );
}

/** The page every discovery screen sits on: stepper, the step's column and its side panel. */
export function Page({ step, children, side, session, selectingModels }: {
  selectingModels?: boolean;
  step: number;
  children: ReactNode;
  side?: ReactNode;
  session?: { path: string; written: number; total: number; runtime?: string };
}) {
  if (session && graphiteEnabled()) {
    return (
      <main className="studio-discovery">
        <div className="studio-discovery-rail">
          <span className="truncate font-mono text-xs text-ink-2">{session.path.split("/").pop()}</span>
          <DiscoveryStepper step={step} phasesOnly selectingModels={selectingModels} />
        </div>
        <div className="studio-discovery-scroll">
          <div className="studio-discovery-grid" data-has-preview={!!side}>
            <section className="studio-discovery-work">{children}</section>
            {side}
          </div>
        </div>
        <footer className="studio-discovery-footer">
          <span>{t("{0} of {1} documents written", session.written, session.total)}</span>
          <span className="studio-discovery-runtime">{session.runtime ?? t("Runs in your own Claude Code")}</span>
          <code className="min-w-0 truncate" title={session.path}>{session.path}</code>
        </footer>
      </main>
    );
  }
  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto" data-tauri-drag-region>
      <div className="flex flex-col items-center gap-7 px-6 py-8">
        <DiscoveryStepper step={step} />
        <div className="flex w-full max-w-[1064px] items-start gap-6">
          <section className="flex min-w-0 flex-1 flex-col gap-4">{children}</section>
          {side}
        </div>
      </div>
    </main>
  );
}

export function Header({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <header className="studio-discovery-heading flex flex-col gap-2">
      <span className="text-xs font-semibold text-primary-text">{eyebrow}</span>
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children && <p className="text-base leading-5 text-ink-2">{children}</p>}
    </header>
  );
}

/** The side panel: a header with an icon and a tag, then its rows. */
export function Panel({ icon: Icon, title, tag, children }: { icon: LucideIcon; title: string; tag?: string; children: ReactNode }) {
  return (
    <aside aria-label={title} className="studio-discovery-panel flex w-[430px] shrink-0 flex-col overflow-hidden rounded-[14px] border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line bg-subtle px-4 py-3">
        <Icon size={14} className="text-ink-2" />
        <span className="truncate text-sm font-semibold">{title}</span>
        <span className="flex-1" />
        {tag && <span className="text-xs text-ink-3">{tag}</span>}
      </div>
      {children}
    </aside>
  );
}

export function Primary({ onClick, label, disabled = false, busy = false }: { onClick: () => void; label: string; disabled?: boolean; busy?: boolean }) {
  const Icon = busy ? LoaderCircle : ArrowRight;
  return (
    <button onClick={onClick} disabled={disabled || busy} className="studio-discovery-primary flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground disabled:opacity-50">
      {label} <Icon size={16} className={busy ? "motion-safe:animate-spin" : ""} />
    </button>
  );
}

export function Secondary({ onClick, label, disabled = false }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="h-10 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong disabled:opacity-50">
      {label}
    </button>
  );
}

/** Six segments, one per readiness check: done in green, partial in amber. */
export function ScoreBar({ states }: { states: ("done" | "partial" | "missing")[] }) {
  return (
    <span aria-hidden className="flex flex-1 items-center gap-1">
      {states.map((s, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${s === "done" ? "bg-ok" : s === "partial" ? "bg-busy" : "bg-line"}`} />
      ))}
    </span>
  );
}

/** A choice that toggles on and off, for short lists of options. */
export function Chip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${on ? "border-primary bg-primary-soft font-semibold text-primary-text" : "border-line-strong bg-surface font-medium"}`}>
      {on && <Check size={12} />} {label}
    </button>
  );
}
