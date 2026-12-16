import { ArrowRight, FileDiff, Inbox, Radio } from "lucide-react";
import { type Ref } from "react";
import type { Bots } from "../../lib/bots";
import { statusLabel } from "../../lib/bots";
import { ROLES, TEAM } from "../../lib/format";
import type { HistoryEntry } from "../../lib/history";
import { plural, t } from "../../lib/i18n";
import type { InboxItem, Role } from "../../lib/types";
import { BotText } from "../shared";
import { type ActivityDocument, type Decision } from "./timeline";

type Pending = { id: string; title: string; role: Role; decision: Decision; group: string | null; label: string };

export function pendingActions(items: InboxItem[], bots: Bots): Pending[] {
  const requests = TEAM.flatMap((role) => {
    const bot = bots[role];
    const pending = bot?.question ?? bot?.approval;
    if (!pending) return [];
    const label = bot?.question ? t("Answer a question") : t("Review a permission");
    const title = bot?.question?.questions[0]?.question ?? bot?.approval?.action ?? label;
    return [{ id: `${role}:${pending.requestId}`, title, role, group: null, label,
      decision: { kind: "agent" as const, role, request: pending.requestId, requestKind: bot?.question ? "question" as const : "approval" as const, sessionId: bot?.sessionId } }];
  });
  return [...requests, ...items.map(({ card, author }) => ({
    id: card.id, title: card.title, role: author,
    group: card.stage === "tasks" ? card.id.split(" · ")[0] : null,
    label: card.stage === "tasks" ? t("Assign a task") : t("Review decision"),
    decision: { kind: "artifact" as const, id: card.id },
  }))];
}

export function OperationsSummary({ bots, docs, history, pending, onPending, onReview }: {
  bots: Bots; docs: ActivityDocument[]; history: HistoryEntry[]; pending: Pending[];
  onPending: () => void; onReview: (doc: ActivityDocument) => void;
}) {
  const active = TEAM.filter((role) => bots[role]?.status === "thinking" || bots[role]?.status === "working");
  const waiting = TEAM.filter((role) => bots[role]?.status === "waiting_for_po");
  const stopped = TEAM.filter((role) => bots[role]?.status === "paused" || bots[role]?.status === "blocked");
  const roles = active.length ? active : waiting.length ? waiting : stopped;
  const lastReview = docs.reduce<ActivityDocument | undefined>((latest, doc) =>
    doc.reviewed_at && doc.reviewed_at > (latest?.reviewed_at ?? 0) ? doc : latest, undefined);
  const assigned = pending.filter(({ group }) => group).length;
  const decisions = pending.length - assigned;
  const lastTurn = [...history].reverse().find(({ event }) => event?.type === "turn_completed");
  return <div className="ops-overview" aria-label={t("Workspace status")}>
    <section className="ops-overview-card">
      <h2><Radio size={15} aria-hidden />{t("Happening now")}</h2>
      {roles.length ? <ul>{roles.map((role) => <li key={role}><strong>{ROLES[role].short}</strong><span>{statusLabel(bots[role])}</span></li>)}</ul>
        : <strong>{t("No agents are running")}</strong>}
    </section>
    <section className="ops-overview-card ops-overview-attention">
      <h2><Inbox size={15} aria-hidden />{t("Needs your decision")}</h2>
      <strong>{plural(decisions, "{0} item to review", "{0} items to review")}</strong>
      {assigned > 0 && <p>{plural(assigned, "{0} task to assign", "{0} tasks to assign")}</p>}
      {pending.length > 0 && <button type="button" className="ops-button ops-quiet" onClick={onPending}>{t("View pending items")}<ArrowRight size={14} /></button>}
    </section>
    <section className="ops-overview-card">
      <h2><FileDiff size={15} aria-hidden />{t("Latest result")}</h2>
      {lastReview ? <><strong>{lastReview.id} · {lastReview.title}</strong>
        <button type="button" className="ops-button ops-quiet" onClick={() => onReview(lastReview)}>{t("Review changes")}<ArrowRight size={14} /></button></>
        : lastTurn?.event?.type === "turn_completed" ? <><strong>{ROLES[lastTurn.bot].short} · {lastTurn.event.ok ? t("Run completed") : t("Run stopped")}</strong>
          <p className="line-clamp-2">{lastTurn.event.summary}</p></> : <p>{t("No completed runs yet.")}</p>}
    </section>
  </div>;
}

export function PendingActions({ pending, heading, onReview, onOpenInbox }: {
  pending: Pending[]; heading: Ref<HTMLHeadingElement>; onReview: (decision: Decision) => void; onOpenInbox: () => void;
}) {
  const groups = new Map<string | null, Pending[]>();
  for (const item of pending) {
    const group = groups.get(item.group) ?? [];
    group.push(item);
    groups.set(item.group, group);
  }
  function entry(item: Pending) {
    return <li className="ops-decision" key={item.id}>
      <small>{item.id.startsWith(`${item.role}:`) ? ROLES[item.role].short : item.id}</small>
      <BotText text={item.title} />
      <button type="button" className="ops-button ops-accent" onClick={() => onReview(item.decision)}>{item.label}<ArrowRight size={13} /></button>
    </li>;
  }
  return <aside className="ops-pending" aria-label={t("Needs your decision")}>
    <h2 ref={heading} tabIndex={-1}>{t("Needs your decision")}</h2>
    {pending.length ? <ul className="ops-pending-list">
      {(groups.get(null) ?? []).map(entry)}
      {[...groups].filter(([id]) => id !== null).map(([id, items]) => <li className="ops-task-group" key={id}>
        <details><summary>{id} · {plural(items.length, "{0} task to assign", "{0} tasks to assign")}</summary>
          <ul className="ops-pending-list">{items.map(entry)}</ul>
        </details>
      </li>)}
    </ul> : <p>{t("Nothing needs your decision right now.")}</p>}
    <button type="button" className="ops-button ops-quiet" onClick={onOpenInbox}>{t("Open in Decision inbox")}<ArrowRight size={14} /></button>
  </aside>;
}
