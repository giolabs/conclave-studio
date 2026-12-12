import { Check, LoaderCircle, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { InstallMethod, InstallPlan, Requirement } from "../../lib/types";
import { Actions, Note, Sheet } from "./Sheet";
import { t } from "../../lib/i18n";
import { Button } from "@/components/ui/button";

export type RunState = "running" | "checking" | "done" | "failed" | "stopped";

type StepState = "done" | "active" | "todo" | "failed";

const STEP_TONE: Record<StepState, string> = { done: "bg-ok-soft text-ok", active: "bg-primary-soft text-primary-text", todo: "bg-subtle text-ink-3", failed: "bg-bad-soft text-bad" };

function Step({ state, title, detail }: { state: StepState; title: string; detail: string }) {
  return (
    <li data-state={state} className="flex items-center gap-3">
      <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${STEP_TONE[state]}`}>
        {state === "done" ? <Check size={12} /> : state === "failed" ? <X size={12} /> : state === "active" ? <LoaderCircle size={12} className="animate-spin" /> : null}
      </span>
      <span className={`shrink-0 text-sm ${state === "todo" ? "text-ink-3" : "text-ink"}`}>{title}</span>
      <span className="min-w-0 truncate font-mono text-xs text-ink-3">{detail}</span>
    </li>
  );
}

function clock(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Seconds since the sheet opened, frozen once the run is over. */
function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

function LiveLog({ command, lines, elapsed }: { command: string; lines: string[]; elapsed: number }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // jsdom has no scrollIntoView, and some browsers return a promise from it.
    end.current?.scrollIntoView?.({ block: "end" });
  }, [lines.length]);
  return (
    <div aria-label={t("Live output")} className="flex h-40 flex-col gap-1 overflow-y-auto rounded-xl bg-[#0F1014] px-3.5 py-3 font-mono text-xs leading-[18px] text-white/65">
      <div className="flex font-sans text-xs text-white/60">
        <span className="flex-1">{t("Live output")}</span>
        <span className="text-white/40">{clock(elapsed)}</span>
      </div>
      <span className="text-white/90">{`$ ${command}`}</span>
      {lines.slice(-200).map((line, i) => (
        <span key={i} className="break-all whitespace-pre-wrap">{line}</span>
      ))}
      <div ref={end} />
    </div>
  );
}

/** What the last step and the note say once the run is over. */
function outcome(state: RunState, row: Requirement | undefined, name: string): string | null {
  if (state === "failed") return t("The command failed. Its output is above: fix what it reports and try again, or run it in your own terminal.");
  if (state === "stopped") return t("Stopped. Nothing else runs until you ask.");
  if (state !== "done") return null;
  if (!row) return t("The command finished. Check again to see where things stand.");
  if (row.status === "ready") return t("{0} is ready.", name);
  return t("The command finished, but this still shows \"{0}\". If it opened another window, finish there and check again.", row.pill);
}

interface ProgressSheetProps {
  plan: InstallPlan;
  method: InstallMethod;
  state: RunState;
  lines: string[];
  /** The tool's row after the run, to say whether it worked. */
  row: Requirement | undefined;
  logPath: string;
  onStop: () => void;
  onRetry: () => void;
  onTerminal: () => void;
  onClose: () => void;
}

/** A running install or update: the steps, the command's live output and a way to stop it. */
export function ProgressSheet({ plan, method, state, lines, row, logPath, onStop, onRetry, onTerminal, onClose }: ProgressSheetProps) {
  const running = state === "running" || state === "checking";
  const elapsed = useElapsed(running);
  const ran: StepState = state === "running" ? "active" : state === "failed" || state === "stopped" ? "failed" : "done";
  const fixed = row?.status === "ready";
  const checked: StepState = state === "checking" ? "active" : state === "done" && row ? (fixed ? "done" : "failed") : "todo";
  const said = outcome(state, row, row?.name ?? plan.title);
  return (
    <Sheet icon={RefreshCw} title={running ? `${plan.title}…` : plan.title} summary={plan.summary} width={620} onDismiss={running ? undefined : onClose}>
      <ol aria-label={t("Steps")} className="flex flex-col gap-2.5">
        <Step state="done" title={plan.update ? t("Found how it was installed") : t("Method chosen")} detail={method.title} />
        <Step state={ran} title={plan.update ? t("Running the update") : t("Running the install")} detail={method.command} />
        <Step state={checked} title={t("Checking the result")} detail={state === "done" && row ? row.detail : t("Studio looks for it again")} />
      </ol>
      <LiveLog command={method.command} lines={lines} elapsed={elapsed} />
      {said && <p role="status" className={`text-sm ${state === "done" && fixed ? "text-ok" : "text-bad"}`}>{said}</p>}
      <Note>{t("Saved to {0}.", logPath)}</Note>
      <Actions>
        {running ? (
          <Button variant="outline" size="lg" onClick={onStop} disabled={state !== "running"}>
            {t("Stop")}
          </Button>
        ) : (
          state !== "done" && (
            <Button variant="outline" size="lg" onClick={onTerminal}>
              {t("Open in Terminal")}
            </Button>
          )
        )}
        <span className="flex-1" />
        {!running && state !== "done" && (
          <Button variant="outline" size="lg" onClick={onRetry}>
            {t("Try again")}
          </Button>
        )}
        <Button size="lg" onClick={onClose} disabled={running}>
          {running ? (plan.update ? t("Updating…") : t("Installing…")) : t("Done")}
        </Button>
      </Actions>
    </Sheet>
  );
}
