import { PermissionDetails } from "../PermissionDetails";
// The live feed: what each bot is doing and saying right now, then everything that happened,
// newest first: the bots' messages and actions from their kept conversations, and every
// handoff. Approvals are answered here; questions go to the Decision inbox.
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useApi } from "../../lib/api";
import { type BotLive, type Bots, statusLabel } from "../../lib/bots";
import { type FeedFilter, handoffKey, isBetweenBots } from "../../lib/flow";
import { ROLES, activityVerb, ago } from "../../lib/format";
import { type HistoryEntry, asksYou, summary } from "../../lib/history";
import type { Activity, BotStatus, Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { BotText } from "../shared";
import { t } from "../../lib/i18n";
import { Button } from "@/components/ui/button";

const SHOWN: BotStatus[] = ["thinking", "working", "waiting_for_po", "blocked", "paused"];
const TAIL = 280;

function Route({ from, to }: { from: Role; to?: Role }) {
  return (
    <span className="flex shrink-0 items-center gap-1 text-ink-3">
      <Avatar role={from} size={18} />
      {to && <ArrowRight size={11} />}
      {to && <Avatar role={to} size={18} />}
    </span>
  );
}

/** A bot at work: its action, the handoff it is on, its words as they come, and what it asks. */
function LiveItem({ role, b, task, onInbox }: { role: Role; b: BotLive; task: Activity | undefined; onInbox?: () => void }) {
  const api = useApi();
  const [error, setError] = useState<string | null>(null);
  const words = b.streaming || b.lastText || "";
  const asks = b.status === "waiting_for_po";
  const answer = (ok: boolean) => b.approval && api.approve(role, b.approval.requestId, ok).catch((e: unknown) => setError(String(e)));
  return (
    <li data-testid={`live-${role}`} className={`flex flex-col gap-1.5 border-b border-line px-4 py-2.5 ${asks ? "bg-needs-po-soft" : "bg-subtle"}`}>
      <div className="flex items-center gap-1.5 text-xs">
        <Route from={role} to={asks ? "po" : undefined} />
        <span className={`truncate font-semibold ${asks ? "text-needs-po" : b.status === "blocked" ? "text-bad" : "text-ink"}`}>{asks ? t("{0} asks you", ROLES[role].short) : t("{0} is working", ROLES[role].short)}</span>
        <span className="flex-1" />
        <span className="shrink-0 truncate text-2xs text-ink-3">{statusLabel(b)}</span>
      </div>
      {task && (
        <p className="truncate text-2xs text-ink-2">
          <span className="font-mono font-semibold text-ink">{task.handoff.artifact}</span> {task.title}
        </p>
      )}
      {words && <BotText text={words.length > TAIL ? `…${words.slice(-TAIL)}` : words} className={`text-xs text-ink-2 ${b.streaming ? "caret" : ""}`} />}
      {b.approval && (
        <>
          <PermissionDetails approval={b.approval} />
          <div className="flex gap-1.5 pt-0.5">
            <Button variant="outline" size="sm" onClick={() => answer(false)}>{t("Deny")}</Button>
            <Button size="sm" onClick={() => answer(true)}>{t("Approve")}</Button>
          </div>
        </>
      )}
      {b.question && onInbox && (
        <div className="pt-0.5">
          <Button size="sm" onClick={onInbox}>{t("Answer in the inbox")}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-2xs text-bad">{error}</p>}
    </li>
  );
}

function HandoffItem({ a, now, onOpen }: { a: Activity; now: number; onOpen?: (id: string) => void }) {
  const h = a.handoff;
  const toYou = h.to === "po" && h.stage !== "done";
  const sentBack = h.from !== "po" && h.note !== null && h.to !== "po";
  const isTask = h.artifact.includes(" · ");
  return (
    <li data-testid="feed-handoff" className={`flex flex-col gap-1 border-b border-line px-4 py-2.5 ${toYou ? "bg-needs-po-soft" : ""}`}>
      <div className="flex items-center gap-1.5 text-xs">
        <Route from={h.from} to={h.to} />
        <span className={`truncate font-semibold ${toYou ? "text-needs-po" : sentBack ? "text-bad" : "text-ink"}`}>{`${ROLES[h.from].short} → ${ROLES[h.to].short}`}</span>
        <span className="flex-1" />
        <span className="shrink-0 font-mono text-2xs text-ink-3">{ago(h.at_ms, now)}</span>
      </div>
      <p className="text-xs leading-[1.4] text-ink-2">{h.note ?? `${ROLES[h.from].name} ${activityVerb(a)}`}</p>
      <button disabled={isTask || !onOpen} onClick={() => onOpen?.(h.artifact)} className="self-start rounded-md border border-line bg-subtle px-1.5 font-mono text-2xs text-ink-2 enabled:hover:text-ink">
        {a.title ? `${h.artifact} · ${a.title}` : h.artifact}
      </button>
    </li>
  );
}

/** What a bot said or did in an earlier moment of its conversation. */
function SaidItem({ e, now }: { e: HistoryEntry; now: number }) {
  const event = e.event ?? null;
  const line = event ? summary(event) : null;
  const toYou = asksYou(event);
  const failed = event?.type === "turn_completed" && !event.ok;
  const head = e.asked ? `${ROLES.po.short} → ${ROLES[e.bot].short}` : ROLES[e.bot].short;
  return (
    <li data-testid="feed-said" className={`flex flex-col gap-1 border-b border-line px-4 py-2 ${toYou ? "bg-needs-po-soft" : ""}`}>
      <div className="flex items-center gap-1.5 text-xs">
        {e.asked ? <Route from="po" to={e.bot} /> : <Route from={e.bot} to={toYou ? "po" : undefined} />}
        <span className={`truncate font-semibold ${toYou ? "text-needs-po" : failed ? "text-bad" : "text-ink"}`}>{head}</span>
        {line !== null && <span className={`min-w-0 truncate ${failed ? "text-bad" : "text-ink-2"}`}>{line}</span>}
        {e.asked?.about && <span className="shrink-0 font-mono text-2xs text-ink-3">{e.asked.about}</span>}
        <span className="flex-1" />
        <span className="shrink-0 font-mono text-2xs text-ink-3">{ago(e.at_ms, now)}</span>
      </div>
      {e.asked && <p className="text-xs leading-[1.4] text-ink">{e.asked.text}</p>}
      {event?.type === "text" && <BotText text={event.text} className="text-xs text-ink-2" />}
    </li>
  );
}

/** How many past entries show before "Show older". */
const PAGE = 150;

type Past = { at: number; key: string; handoff: Activity } | { at: number; key: string; said: HistoryEntry };

/** Handoffs and conversation entries the filter keeps, newest first. */
function past(activity: Activity[], history: HistoryEntry[], filter: FeedFilter): Past[] {
  const handoffs = activity.filter((a) => (filter === "bots" ? isBetweenBots(a) : filter === "you" ? a.handoff.to === "po" && a.handoff.stage !== "done" : true));
  const said = history.filter((e) => (filter === "you" ? asksYou(e.event) : filter === "bots" ? !e.asked : true));
  const all: Past[] = [
    ...handoffs.map((a) => ({ at: a.handoff.at_ms, key: `h-${handoffKey(a)}`, handoff: a })),
    ...said.map((e, i) => ({ at: e.at_ms, key: `s-${e.bot}-${e.at_ms}-${i}`, said: e })),
  ];
  return all.sort((a, b) => b.at - a.at);
}

const FILTERS: [FeedFilter, string][] = [
  ["all", t("All")],
  ["bots", t("Between bots")],
  ["you", t("For you")],
];

export interface FeedProps {
  activity: Activity[];
  /** The bots' kept conversations, oldest first. */
  history?: HistoryEntry[];
  bots: Bots;
  now: number;
  onOpen?: (id: string) => void;
  onInbox?: () => void;
  className?: string;
}

export function Feed({ activity, history = [], bots, now, onOpen, onInbox, className = "" }: FeedProps) {
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [shown, setShown] = useState(PAGE);
  const working = (Object.entries(bots) as [Role, BotLive][]).filter(([, b]) => SHOWN.includes(b.status));
  const live = working.filter(([, b]) => filter === "all" || (filter === "you" ? b.status === "waiting_for_po" : b.status !== "waiting_for_po"));
  const earlier = past(activity, history, filter);
  const forYou = working.filter(([, b]) => b.status === "waiting_for_po").length + activity.filter((a) => a.handoff.to === "po" && a.handoff.stage !== "done").length;
  return (
    <section aria-label={t("Live feed")} className={`flex min-h-0 flex-col bg-surface ${className}`}>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">{t("Live feed")}</h2>
        <span className={`flex items-center gap-1.5 text-2xs ${working.length ? "text-ok" : "text-ink-3"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${working.length ? "busy-dot bg-ok" : "bg-idle"}`} />
          {working.length ? t("streaming") : t("quiet")}
        </span>
      </div>
      <div role="tablist" aria-label={t("Feed filter")} className="flex gap-1 px-4 py-2">
        {FILTERS.map(([f, label]) => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`rounded-md px-2.5 py-[3px] text-2xs ${filter === f ? "bg-primary-soft font-semibold text-primary-text" : "border border-line text-ink-2 hover:text-ink"}`}>
            {f === "you" && forYou ? `${label} · ${forYou}` : label}
          </button>
        ))}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {working.length === 0 && filter !== "you" && <li className="px-4 py-3 text-xs leading-[1.45] text-ink-3">{t("Nobody is working. Send an idea or assign a task and you will see it move here.")}</li>}
        {live.map(([role, b]) => (
          <LiveItem key={role} role={role} b={b} task={activity.find((a) => a.handoff.to === role)} onInbox={onInbox} />
        ))}
        {earlier.slice(0, shown).map((p) => ("handoff" in p ? <HandoffItem key={p.key} a={p.handoff} now={now} onOpen={onOpen} /> : <SaidItem key={p.key} e={p.said} now={now} />))}
        {earlier.length > shown && (
          <li>
            <button onClick={() => setShown((n) => n + PAGE)} className="w-full px-4 py-2.5 text-left text-xs font-medium text-ink-2 hover:text-ink">
              {t("Show older")}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
