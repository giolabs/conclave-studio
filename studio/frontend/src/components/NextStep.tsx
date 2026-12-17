// The PO's next steps as buttons: one card on the Team board, a strip on the Handoff flow
// ("Next step · Team board" and "Next step · Live flow" frames of conclave-studio.pen).
import { ArrowRight, ChevronLeft, ChevronRight, CircleArrowRight, Copy, MessageCircle, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ROLES, ago } from "../lib/format";
import { t } from "../lib/i18n";
import type { NextStep, StepAction } from "../lib/nextSteps";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Role } from "../lib/types";
import { Avatar } from "./Avatar";

export interface NextStepProps {
  steps: NextStep[];
  now: number;
  /** Do the step; `runner` is the bot the PO picked when the route is a choice, `remember` saves that pick. */
  onDo: (step: NextStep, runner?: Role, remember?: boolean) => void;
  onAsk: (role: Role) => void;
  onDismiss: (step: NextStep) => void;
  onCopy: (command: string) => void;
}

/** What the step's main button says. */
function actionLabel(action: StepAction): string {
  if (action.kind === "dispatch") {
    const runner = action.planned.route.runner;
    return runner.type === "bot" ? t("Run with the {0}", ROLES[runner.role].short) : t("Run");
  }
  const target = action.target;
  if ("permission" in target) return t("Review a permission");
  if ("document" in target) return t("Open {0}", target.document);
  if ("bot" in target) return t("Open the {0}", ROLES[target.bot].name);
  if (target.screen === "board" && target.boardTask) return t("Go to task");
  return target.screen === "inbox" ? t("Open the inbox") : t("Open sprints");
}

function Kicker({ step, now }: { step: NextStep; now: number }) {
  const source = step.from === "po" ? null : step.at !== null ? t("from the {0} · {1}", ROLES[step.from].name, ago(step.at, now)) : t("from the {0}", ROLES[step.from].name);
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[10px] font-bold tracking-wide text-primary-text uppercase">{t("Next step")}</span>
      {source && <span className="truncate text-2xs text-ink-3">{`· ${source}`}</span>}
    </div>
  );
}

function CommandChip({ command, onCopy }: { command: string; onCopy: (command: string) => void }) {
  return (
    <button onClick={() => onCopy(command)} title={t("Copy the command")} className="flex max-w-[320px] shrink-0 items-center gap-1 rounded bg-hover px-1.5 py-px font-mono text-2xs text-ink-2 hover:text-ink">
      <span className="truncate">{command}</span>
      <Copy size={11} className="shrink-0 text-ink-3" />
    </button>
  );
}

/** The bots the route offers when the core can't name one. Studio never picks a default. */
function RunnerPick({ candidates, value, onChange }: { candidates: Role[]; value: Role | undefined; onChange: (role: Role) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-xs text-ink-2">
      {t("with")}
      <NativeSelect size="sm" aria-label={t("Bot that runs it")} value={value ?? ""} onChange={(e) => onChange(e.target.value as Role)}>
        <NativeSelectOption value="" disabled>
          {t("Choose a bot")}
        </NativeSelectOption>
        {candidates.map((r) => (
          <NativeSelectOption key={r} value={r}>
            {ROLES[r].short}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}

/** "Remember for this kind of task": saves the pick as a rule in `.conclave/routing.toml`. */
function RememberPick({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-1 text-2xs text-ink-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-primary" />
      {t("Remember for this kind of task")}
    </label>
  );
}

/** The candidates of a step whose route is a choice, or null. */
function choiceOf(step: NextStep): Role[] | null {
  const a = step.action;
  return a.kind === "dispatch" && a.planned.route.runner.type === "choose" ? a.planned.route.runner.candidates.map((c) => c.role) : null;
}

function Pager({ at, count, onMove }: { at: number; count: number; onMove: (index: number) => void }) {
  return (
    <span className="flex items-center gap-0.5 font-mono text-2xs text-ink-3">
      <button aria-label={t("Previous step")} disabled={at === 0} onClick={() => onMove(at - 1)} className="disabled:opacity-40">
        <ChevronLeft size={13} />
      </button>
      {t("{0} of {1}", at + 1, count)}
      <button aria-label={t("Following step")} disabled={at === count - 1} onClick={() => onMove(at + 1)} className="disabled:opacity-40">
        <ChevronRight size={13} />
      </button>
    </span>
  );
}

/** One step at a time on the Team board, with a pager when there are more. */
export function NextStepCard({ steps, now, onDo, onAsk, onDismiss, onCopy }: NextStepProps) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<Record<string, Role>>({});
  const [remember, setRemember] = useState<Record<string, boolean>>({});
  if (!steps.length) return null;
  const at = Math.min(index, steps.length - 1);
  const step = steps[at];
  const choice = choiceOf(step);
  const runner = picked[step.key];
  const canRemember = choice !== null && step.action.kind === "dispatch" && step.action.planned.action.kind !== "unknown";
  return (
    <section aria-label={t("Next step")} data-testid="next-step" className="mx-6 mb-1 flex items-center gap-3 rounded-xl border border-primary bg-surface px-3.5 py-3 shadow-sm">
      <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-primary-soft text-primary-text">
        <CircleArrowRight size={17} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Kicker step={step} now={now} />
        <h2 className="truncate text-sm font-semibold text-ink">{step.title}</h2>
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs text-ink-2">{step.detail}</span>
          {step.command && <CommandChip command={step.command} onCopy={onCopy} />}
        </div>
      </div>
      {choice && (
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <RunnerPick candidates={choice} value={runner} onChange={(r) => setPicked((p) => ({ ...p, [step.key]: r }))} />
          {canRemember && <RememberPick checked={remember[step.key] ?? false} onChange={(on) => setRemember((m) => ({ ...m, [step.key]: on }))} />}
        </div>
      )}
      {step.from !== "po" && (
        <Button variant="outline" size="sm" onClick={() => onAsk(step.from)}>
          <MessageCircle size={13} className="text-ink-2" />
          {t("Ask the {0}", ROLES[step.from].short)}
        </Button>
      )}
      <Button size="sm" disabled={choice !== null && !runner} onClick={() => onDo(step, runner, remember[step.key] ?? false)}>
        <ArrowRight size={13} />
        {actionLabel(step.action)}
      </Button>
      {steps.length > 1 && <Pager at={at} count={steps.length} onMove={setIndex} />}
      <button aria-label={t("Dismiss")} onClick={() => onDismiss(step)} className="text-ink-3 hover:text-ink">
        <X size={13} />
      </button>
    </section>
  );
}

/** Up to three steps side by side on the Handoff flow; the first is the main one. */
export function NextStepsStrip({ steps, onDo, onDismiss }: Pick<NextStepProps, "steps" | "onDo" | "onDismiss">) {
  if (!steps.length) return null;
  return (
    <section aria-label={t("Your next steps")} data-testid="next-steps" className="mx-4 mt-3 flex items-center gap-2.5 overflow-hidden rounded-xl border border-primary bg-surface px-3 py-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
        <CircleArrowRight size={15} />
      </span>
      <span className="flex shrink-0 flex-col">
        <span className="text-[10px] font-bold tracking-wide text-primary-text uppercase">{t("Your next steps")}</span>
        <span className="text-2xs text-ink-3">{t("From what the bots finished")}</span>
      </span>
      {steps.slice(0, 3).map((step, i) => (
        <button key={step.key} onClick={() => onDo(step)} className={`flex min-w-0 items-center gap-2 rounded-[10px] border py-1.5 pr-2.5 pl-1.5 text-left ${i === 0 ? "border-transparent bg-primary text-primary-foreground" : "border-line bg-subtle text-ink hover:border-line-strong"}`}>
          <Avatar role={step.from} size={22} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold">{step.title}</span>
            <span className={`truncate text-2xs ${i === 0 ? "opacity-85" : "text-ink-3"}`}>{step.detail}</span>
          </span>
          <ArrowRight size={13} className="shrink-0" />
        </button>
      ))}
      <span className="flex-1" />
      <button aria-label={t("Dismiss")} onClick={() => steps.slice(0, 3).forEach(onDismiss)} className="shrink-0 text-ink-3 hover:text-ink">
        <X size={13} />
      </button>
    </section>
  );
}
