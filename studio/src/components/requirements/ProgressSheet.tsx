import { Check, LoaderCircle, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { InstallMethod, InstallPlan, Requirement } from "../../lib/types";
import { Actions, Note, SHEET_BUTTON, SHEET_PRIMARY, Sheet } from "./Sheet";

export type RunState = "running" | "checking" | "done" | "failed" | "stopped";

type StepState = "done" | "active" | "todo" | "failed";

const STEP_TONE: Record<StepState, string> = { done: "bg-ok-soft text-ok", active: "bg-accent-soft text-accent-text", todo: "bg-subtle text-ink-3", failed: "bg-bad-soft text-bad" };

function Step({ state, title, detail }: { state: StepState; title: string; detail: string }) {
  return (
    <li data-state={state} className="flex items-center gap-3">
      <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${STEP_TONE[state]}`}>
        {state === "done" ? <Check size={12} /> : state === "failed" ? <X size={12} /> : state === "active" ? <LoaderCircle size={12} className="animate-spin" /> : null}
      </span>
      <span className={`shrink-0 text-[13px] ${state === "todo" ? "text-ink-3" : "text-ink"}`}>{title}</span>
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
    <div aria-label="Live output" className="flex h-40 flex-col gap-1 overflow-y-auto rounded-xl bg-[#0F1014] px-3.5 py-3 font-mono text-xs leading-[18px] text-white/65">
      <div className="flex font-sans text-[11.5px] text-white/60">
        <span className="flex-1">Live output</span>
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
  if (state === "failed") return "The command failed. Its output is above: fix what it reports and try again, or run it in your own terminal.";
  if (state === "stopped") return "Stopped. Nothing else runs until you ask.";
  if (state !== "done") return null;
  if (!row) return "The command finished. Check again to see where things stand.";
  if (row.status === "ready") return `${name} is ready.`;
  return `The command finished, but this still shows "${row.pill}". If it opened another window, finish there and check again.`;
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
  const verb = plan.update ? "update" : "install";
  const said = outcome(state, row, row?.name ?? plan.title);
  return (
    <Sheet icon={RefreshCw} title={running ? `${plan.title}…` : plan.title} summary={plan.summary} width={620}>
      <ol aria-label="Steps" className="flex flex-col gap-2.5">
        <Step state="done" title={plan.update ? "Found how it was installed" : "Method chosen"} detail={method.title} />
        <Step state={ran} title={`Running the ${verb}`} detail={method.command} />
        <Step state={checked} title="Checking the result" detail={state === "done" && row ? row.detail : "Studio looks for it again"} />
      </ol>
      <LiveLog command={method.command} lines={lines} elapsed={elapsed} />
      {said && <p role="status" className={`text-[12.5px] ${state === "done" && fixed ? "text-ok" : "text-bad"}`}>{said}</p>}
      <Note>{`Saved to ${logPath}.`}</Note>
      <Actions>
        {running ? (
          <button onClick={onStop} disabled={state !== "running"} className={SHEET_BUTTON}>
            Stop
          </button>
        ) : (
          state !== "done" && (
            <button onClick={onTerminal} className={SHEET_BUTTON}>
              Open in Terminal
            </button>
          )
        )}
        <span className="flex-1" />
        {!running && state !== "done" && (
          <button onClick={onRetry} className={SHEET_BUTTON}>
            Try again
          </button>
        )}
        <button onClick={onClose} disabled={running} className={SHEET_PRIMARY}>
          {running ? (plan.update ? "Updating…" : "Installing…") : "Done"}
        </button>
      </Actions>
    </Sheet>
  );
}
