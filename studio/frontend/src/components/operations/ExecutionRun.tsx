import { ArrowLeft, Terminal } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { BotEvent, BotLive } from "../../lib/bots";
import { describe, statusLabel } from "../../lib/bots";
import { ROLES } from "../../lib/format";
import { summary, type HistoryEntry } from "../../lib/history";
import { t } from "../../lib/i18n";
import { executionHistory, type ExecutionFocus, type PermissionRequest } from "../../lib/permissions";
import { PermissionLink } from "../inbox/PermissionApproval";
import { BotText, Pill } from "../shared";
import "./operations.css";

function operation(event: BotEvent) {
  const action = "action" in event ? event.action : null;
  if (!action) return null;
  return action.kind === "command" ? action.command : describe(action);
}

export function ExecutionRun({ focus, history, live, onBack, onPermission }: {
  focus: ExecutionFocus; history: HistoryEntry[]; live?: BotLive; onBack: () => void; onPermission: (request: PermissionRequest) => void;
}) {
  const [follow, setFollow] = useState(true);
  const log = useRef<HTMLElement>(null);
  const entries = executionHistory(history, focus);
  const latest = entries.at(-1);
  useLayoutEffect(() => {
    if (follow && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [follow, latest]);
  const last = latest?.event;
  const finished = last?.type === "turn_completed" ? last : null;
  const current = !finished && (!focus.sessionId || live?.sessionId === focus.sessionId) ? live : undefined;
  const status = finished ? finished.ok ? t("Run completed") : t("Run stopped") : current ? statusLabel(current) : t("Recorded activity");
  return (
    <main className="ops-room" aria-label={t("Execution details")} data-execution-role={focus.role} data-execution-session={focus.sessionId ?? undefined}>
      <div className="ops-main">
        <header className="ops-heading">
          <button type="button" className="ops-button" onClick={onBack}><ArrowLeft size={14} />{t("Operations room")}</button>
          <h1>{focus.artifact ?? t("Execution details")}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{ROLES[focus.role].name}</strong>
            <Pill tone={finished?.ok ? "ok" : current?.approval ? "needs-po" : "idle"}>{status}</Pill>
            {!finished && <PermissionLink role={focus.role} live={current} onPermission={onPermission} />}
            <label className="ml-auto flex items-center gap-2 text-xs text-ink-2">
              <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
              {t("Follow latest")}
            </label>
          </div>
        </header>
        <section ref={log} className="ops-feed rounded-lg border border-line bg-surface p-3"
          aria-label={t("Execution log")} tabIndex={0}>
          {entries.length === 0 && <p role="status" className="p-2 text-xs text-ink-2">{t("Loading activity…")}</p>}
          {entries.map(({ event, at_ms }, index) => {
            if (!event) return null;
            const item = operation(event);
            const label = summary(event);
            if (!label && !item && event.type !== "text" && event.type !== "turn_completed") return null;
            return <div className="border-b border-line px-2 py-2.5" key={`${at_ms}-${index}`}>
              {label && <p className="text-xs font-semibold text-ink-2">{label}</p>}
              {item && <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs"><Terminal className="mr-1 inline" size={13} />{item}</pre>}
              {event.type === "text" && <BotText text={event.text} />}
              {event.type === "turn_completed" && <BotText text={event.summary} />}
            </div>;
          })}
        </section>
      </div>
    </main>
  );
}
