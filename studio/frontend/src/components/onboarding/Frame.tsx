import { ArrowRight, Check, CircleAlert, CircleCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { STEPS } from "../../lib/onboarding";
import { t } from "../../lib/i18n";
import { LangToggle } from "../LangToggle";
import { graphiteEnabled, GraphiteTitleBar } from "../graphite/TitleBar";

/** Where the PO is in the four steps: done ones get a check, the current one is highlighted. */
function Stepper({ step }: { step: number }) {
  return (
    <ol aria-label={t("Setup steps")} className="flex items-center gap-2">
      {STEPS.map((label, i) => {
        const state = i < step ? "done" : i === step ? "current" : "todo";
        return (
          <li key={label} aria-current={state === "current" ? "step" : undefined} data-state={state} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-line-strong" />}
            <span className={`flex h-[34px] items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 ${state === "current" ? "bg-primary-soft" : ""}`}>
              <span className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-2xs font-semibold ${state === "todo" ? "border border-line bg-surface text-ink-2" : "bg-primary text-primary-foreground"}`}>
                {state === "done" ? <Check size={12} /> : i + 1}
              </span>
              <span className={`text-sm ${state === "current" ? "font-semibold text-primary-text" : state === "done" ? "font-medium text-ink" : "font-medium text-ink-3"}`}>{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The window of every first-launch step: drag area, stepper, the step, and the footer. */
export function Frame({ step, version, children }: { step: number; version: string; children: ReactNode }) {
  const cover = graphiteEnabled() && step === 0;
  return (
    <main className="studio-onboarding flex h-full flex-col" data-tauri-drag-region>
      {graphiteEnabled() ? <GraphiteTitleBar title={cover ? "Conclave Studio" : t("Set up Conclave Studio")} section={cover ? undefined : t("Step {0} of {1}", step + 1, STEPS.length)} themeControl /> : <div className="h-[52px] shrink-0" data-tauri-drag-region />}
      <div className="studio-onboarding-content flex min-h-0 flex-1 flex-col items-center gap-9 overflow-y-auto px-6 pt-2 pb-6" data-tauri-drag-region>
        {!cover && step < STEPS.length - 1 && <Stepper step={step} />}
        {children}
      </div>
      {!cover && <footer className="flex h-11 shrink-0 items-center gap-4 px-6 text-xs text-ink-3">
        <span className="font-mono text-2xs">{`conclave ${version}`}</span>
        <span className="flex-1">{t("Shown on first launch only")}</span>
        <LangToggle />
      </footer>}
    </main>
  );
}

/** The title and the paragraph under it, at the top of steps 2 to 4. */
export function StepHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-base leading-5 text-ink-2">{children}</p>
    </header>
  );
}

const TONES = { ok: "bg-ok-soft text-ok", bad: "bg-bad-soft text-bad", warn: "bg-needs-po-soft text-needs-po", idle: "bg-idle-soft text-ink-2" };

/** A small status with an icon: installed, signed in, optional. */
export function StatusPill({ tone, icon, children }: { tone: keyof typeof TONES; icon?: LucideIcon; children: ReactNode }) {
  const Icon = icon ?? (tone === "ok" ? CircleCheck : CircleAlert);
  return (
    <span className={`flex h-[21px] items-center gap-[5px] rounded-full px-2 text-xs font-medium ${TONES[tone]}`}>
      <Icon size={12} /> {children}
    </span>
  );
}

export const CARD = "rounded-xl border border-line bg-surface";
export const SECONDARY = "flex h-[30px] shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-ink hover:border-line-strong disabled:opacity-60";

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="h-10 shrink-0 rounded-full border border-line bg-surface px-4 text-base font-medium text-ink hover:border-line-strong">
      {t("Back")}
    </button>
  );
}

/** The step's main action, with the arrow of the design. */
export function NextButton({ onClick, disabled = false, wide = false, children }: { onClick: () => void; disabled?: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} className={`flex shrink-0 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-50 ${wide ? "h-[42px] w-full text-sm" : "h-10 px-[18px] text-base"}`}>
      {children} <ArrowRight size={16} />
    </button>
  );
}
