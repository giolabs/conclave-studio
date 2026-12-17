import { ArrowLeft, ArrowUpRight, Terminal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { BotEvent, BotLive } from "../../lib/bots";
import { describe, statusLabel } from "../../lib/bots";
import type { BoardCard, Role } from "../../lib/types";
import { ROLES } from "../../lib/format";
import { summary, type HistoryEntry } from "../../lib/history";
import { t } from "../../lib/i18n";
import { executionHistory, type ExecutionFocus, type PermissionRequest } from "../../lib/permissions";
import { PermissionLink } from "../inbox/PermissionApproval";
import { BotText, Pill } from "../shared";
import { TaskBranchReview } from "./TaskBranchReview";
import "./operations.css";

function operation(event: BotEvent) {
  const action = "action" in event ? event.action : null;
  if (!action) return null;
  return action.kind === "command" ? action.command : describe(action);
}

export function ExecutionRun({ focus, history, live, task, onSpec, onReview, onQuestion, onBack, onPermission }: {
  task?: BoardCard; onSpec?: () => void; onReview?: () => void; onQuestion?: (role: Role, id: string) => void;
  focus: ExecutionFocus; history: HistoryEntry[]; live?: BotLive; onBack: () => void; onPermission: (request: PermissionRequest) => void;
}) {
  const [tab, setTab] = useState<"log" | "changes">("log");
  const [follow, setFollow] = useState(true);
  const log = useRef<HTMLElement>(null);
  const entries = executionHistory(history, focus);
  const latest = entries.at(-1);
  useLayoutEffect(() => {
    if (follow && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [follow, latest]);
  const last = latest?.event;
  const finished = last?.type === "turn_completed" ? last : null;
  const session = entries[0]?.event;
  const sessionId = session?.type === "session_started" ? session.session_id : focus.sessionId;
  const current = !finished && sessionId && live?.sessionId === sessionId ? live : undefined;
  const status = finished ? finished.ok ? t("Run completed") : t("Run stopped") : current ? statusLabel(current) : t("Recorded activity");
  const question = current?.question;
  const implementation = task?.implementer;
  const next = current?.approval ? t("Review the permission to continue this run.") :
    question ? t("Answer the agent to continue this run.") :
    onReview ? t("This task is waiting for your review.") :
    task?.stage === "review" ? t("{0} has the task for review.", ROLES[task.holder].name) :
    task?.stage === "done" ? t("This task is complete.") :
    finished && !finished.ok ? t("Read the last entry to see what stopped the run.") :
    task?.stage === "code" && current ? t("{0} is implementing the task.", ROLES[task.holder].name) : null;
  return (
    <main className="ops-room" aria-label={t("Execution details")} data-execution-role={focus.role} data-execution-session={focus.sessionId ?? undefined}>
      <div className="ops-main">
        <header className="ops-heading">
          <button type="button" className="ops-button" onClick={onBack}><ArrowLeft size={14} />{t("Operations room")}</button>
          <h1>{focus.artifact ?? t("Execution details")}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{ROLES[focus.role].name}</strong>
            <Pill tone={finished?.ok ? "ok" : current?.approval ? "needs-po" : "idle"}>{status}</Pill>
            {onSpec && <button type="button" className="ops-button" onClick={onSpec}>{t("Open SPEC")}<ArrowUpRight size={14} /></button>}
            {question && onQuestion && <button className="ops-button" type="button"
              onClick={() => onQuestion(focus.role, question.requestId)}>{t("Open the inbox")}</button>}
            {!finished && <PermissionLink role={focus.role} live={current} onPermission={onPermission} />}
            <label className="ml-auto flex items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
              {t("Follow latest")}
            </label>
          </div>
          {task && implementation && <div role="group" aria-label={t("Execution view")} className="mt-3 flex gap-2">
            <button type="button" className="ops-button" aria-pressed={tab === "log"} onClick={() => setTab("log")}>{t("Execution log")}</button>
            <button type="button" className="ops-button" aria-pressed={tab === "changes"} onClick={() => setTab("changes")}>{t("Review changes")}</button>
          </div>}
          {next && <div role="status" className="mt-3 rounded-lg border border-line bg-surface p-3 text-xs">
            <strong className="text-primary-text">{t("Next step")}</strong>
            <p className="mt-1 text-ink-2">{next}</p>
            {onReview && !current?.approval && <button type="button" className="ops-button mt-2" onClick={onReview}>{t("Open the inbox")}</button>}
          </div>}
        </header>
        {tab === "changes" && task && implementation ? <TaskBranchReview role={implementation} task={task.id} /> :
        <section ref={log} className="ops-feed rounded-lg border border-line bg-surface p-3"
          aria-label={t("Execution log")} tabIndex={0}>
          {entries.length === 0 && <p role="status" className="p-2 text-xs text-ink-2">{t(focus.awaitingHistory ? "No matching run in the execution log yet." : "Loading activity…")}</p>}
          {entries.map(({ event, at_ms }, index) => {
            if (!event) return null;
            const item = operation(event);
            const label = summary(event);
            if (!label && !item && event.type !== "text" && event.type !== "turn_completed") return null;
            return <div className="border-b border-line px-2 py-2.5" key={`${at_ms}-${index}`}>
              {label && <p className="text-xs font-semibold text-ink-2">{label}</p>}
              {item && <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs"><Terminal className="mr-1 inline" size={13} />{item}</pre>}
              {event.type === "text" && <BotText text={event.text} />}
              {event.type === "turn_completed" && <BotText text={t(event.summary)} />}
            </div>;
          })}
        </section>}
      </div>
    </main>
  );
}
