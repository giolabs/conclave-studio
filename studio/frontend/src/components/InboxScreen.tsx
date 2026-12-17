import { BotQuestions } from "./BotQuestions";
import { Resizer, usePanel } from "../lib/resize";
import { ArrowUpRight, CircleAlert, MessageSquare, Search } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { isBotBusy, type Bots } from "../lib/bots";
import type { HistoryEntry } from "../lib/history";
import { AskBot } from "./AskBot";
import { ROLES, ago, statusName } from "../lib/format";
import type { Activity, DocumentView, InboxItem, Question, Role } from "../lib/types";
import { Avatar } from "./Avatar";
import { PermissionApproval } from "./inbox/PermissionApproval";
import { permissionMatches, permissionRecord, type ExecutionFocus, pendingPermission, type PermissionRequest } from "../lib/permissions";
import { DecisionBar, ImpactPanel, QuestionCard, ReadyPanel, VerifyPanel } from "./Decide";
import { InboxQueue, forRequest, matchesInbox, needsAssignment, requests } from "./inbox/InboxQueue";
import { TaskAssignment } from "./inbox/TaskAssignment";
import { ReviewResult } from "./inbox/ReviewResult";
import { UnresolvedGreyZones } from "./inbox/Unresolved";
import { Button } from "./ui/button";
import { Toolbar } from "./Toolbar";
import { Pill, Segmented } from "./shared";
import { plural, t } from "../lib/i18n";

function greyLabel(n: number): string {
  return plural(n, "{0} grey zone", "{0} grey zones");
}

interface RowProps {
  id: string;
  title: string;
  when: string | null;
  who: Role;
  selected?: boolean;
  onSelect?: () => void;
  children?: ReactNode;
}

/** One entry of the inbox list: id and age, title, then who it involves and a pill. */
function Row({ id, title, when, who, selected = false, onSelect, children }: RowProps) {
  return (
    <li>
      <button onClick={onSelect} disabled={!onSelect} aria-current={selected} className={`flex w-full border-b border-line text-left ${selected ? "bg-primary-soft" : onSelect ? "hover:bg-hover" : ""}`}>
        <span className={`w-[3px] self-stretch ${selected ? "bg-primary" : ""}`} />
        <span className="flex min-w-0 flex-1 flex-col gap-[5px] py-2.5 pr-4 pl-[13px]">
          <span className="flex font-mono text-2xs font-semibold text-ink">
            <span className="flex-1">{id}</span>
            {when && <span className="text-2xs font-normal text-ink-3">{when}</span>}
          </span>
          <span className="truncate text-sm font-medium text-ink">{title}</span>
          <span className="flex items-center gap-1.5 text-xs text-ink-2">
            <Avatar role={who} size={16} />
            <span className="flex-1">{ROLES[who].name}</span>
            {children}
          </span>
        </span>
      </button>
    </li>
  );
}

/** What the PO already decided, read from the handoff log: approvals and change requests. */
function Decided({ activity, now, onOpen, query }: { activity: Activity[]; now: number; onOpen: (id: string) => void; query: string }) {
  const mine = activity.filter((a) => a.handoff.from === "po" && (a.handoff.stage === "done" || a.handoff.note));
  if (mine.length === 0) return <p className="px-4 py-6 text-xs text-ink-3">{t("No decisions yet. What you accept or send back shows up here.")}</p>;
  const matched = mine.filter(({ handoff, title }) => matchesInbox(query, handoff.artifact, title));
  if (!matched.length) return <p className="px-4 py-6 text-xs text-ink-3">{t("No matching decisions.")}</p>;
  return (
    <ul>
      {matched.map((a) => {
        const h = a.handoff;
        const isDocument = !h.artifact.includes(" · ");
        return (
          <Row key={`${h.artifact}-${h.at_ms}`} id={h.artifact} title={a.title} when={ago(h.at_ms, now)} who={h.to} onSelect={isDocument ? () => onOpen(h.artifact) : undefined}>
            {h.stage === "done" ? <Pill tone="ok">{t("Accepted")}</Pill> : <Pill tone="idle">{t("Changes requested")}</Pill>}
          </Row>
        );
      })}
    </ul>
  );
}

function questionKey(question: Question): string {
  return JSON.stringify([question.line, question.text, question.options.map(({ key, text }) => [key, text])]);
}

function Detail({ item, now, onOpen, onDone, bots, history }: {
  item: InboxItem; now: number; onOpen: (id: string) => void; onDone: () => void; bots: Bots; history: HistoryEntry[];
}) {
  const api = useApi();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [chat, setChat] = useState<DocumentView>();
  const [openingChat, setOpeningChat] = useState(false);
  const [chatError, setChatError] = useState<string>();
  const openChat = async () => {
    setOpeningChat(true);
    setChatError(undefined);
    try {
      setChat(await api.document(item.card.id));
    } catch (error) {
      setChatError(String(error));
    } finally {
      setOpeningChat(false);
    }
  };
  const isTask = item.card.status === null;
  const runningReview = item.review?.outcome === "running" && (isBotBusy(bots[item.author]) || now - item.review.started_at < 5000);
  const blockedBy = runningReview ? t("Wait for the review to finish before accepting.") : item.errors[0] ?? (item.card.grey_zones > 0 ? t("Answer the {0} before accepting.", greyLabel(item.card.grey_zones)) : null);
  const since = item.since_ms === null || ago(item.since_ms, now) === t("now") ? "" : ` ${t("{0} ago", ago(item.since_ms, now))}`;
  // An option's key, or the PO's own words for a question without options.
  const answered = item.questions.filter((q) => picked[questionKey(q)]?.trim());
  const save = async (note: string) => {
    try {
      const latest = (await api.inbox()).find(({ card }) => card.id === item.card.id);
      const lines = answered.map((q) => latest?.questions.find((current) => questionKey(current) === questionKey(q)));
      if (lines.some((line) => !line)) throw new Error(t("The questions changed. Review the latest version before saving."));
      // Answering a question can remove its option lines. Work from the end to keep earlier lines stable.
      for (const q of lines.filter((q): q is Question => Boolean(q)).sort((a, b) => b.line - a.line)) {
        const value = picked[questionKey(q)].trim();
        await (q.options.length ? api.answer(item.card.id, q.line, value, note.trim() || null) : api.answerInWords(item.card.id, q.line, value));
      }
    } catch (error) {
      onDone();
      throw error;
    }
  };
  return (
    <div className="studio-inbox-detail flex min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-w-0 flex-1 flex-col gap-4 px-5 py-4">
          <header className="flex flex-col gap-2 border-b border-line pb-4">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-semibold">{item.card.id}</span>
              {item.card.status && (
                <Pill tone="needs-po">
                  <span className="capitalize">{statusName(item.card.status)}</span>
                </Pill>
              )}
              <span className="flex-1" />
              {!isTask && (
                <button type="button" disabled={openingChat} aria-expanded={Boolean(chat)}
                  onClick={() => chat ? setChat(undefined) : void openChat()} className="flex items-center gap-1.5 text-primary-text hover:text-ink disabled:opacity-50">
                  <MessageSquare size={13} /> {t("Ask {0}", ROLES[item.author].name)}
                </button>
              )}
              {!isTask && (
                <button onClick={() => onOpen(item.card.id)} className="flex items-center gap-1 text-ink-2 hover:text-ink">
                  {t("Open document")}{" "}<ArrowUpRight size={12} />
                </button>
              )}
            </div>
            {chatError && <p role="alert" className="text-xs text-bad">{chatError}</p>}
            <h2 className="text-[24px] leading-tight font-semibold tracking-[-0.3px]">{item.card.title}</h2>
            <p className="flex items-center gap-[7px] text-xs text-ink-2">
              <Avatar role={item.author} size={18} /> {ROLES[item.author].name}{" "}{item.since_ms === null ? t("wrote it: only you answer its grey zones") : t("handed this to you")}{since}
            </p>
          </header>
          {item.review && <ReviewResult review={item.review} running={runningReview} />}
          {!isTask && (item.questions.length > 0 || (item.unresolved.length === 0 && !item.review?.patch)) && (
            <div className="flex items-center border-b border-line pb-2 text-sm font-semibold">
              <span className="flex-1">{t("Open questions")}</span>
              <span className="text-xs font-normal text-ink-2">{item.questions.length === 0 ? t("none open") : t("{0} open", item.questions.length)}</span>
            </div>
          )}
          {item.questions.map((q, i) => {
            const key = questionKey(q);
            return <QuestionCard key={`${key}:${i}`} q={q} n={i + 1} picked={picked[key]} onPick={(value) => setPicked((p) => ({ ...p, [key]: value }))} />;
          })}
          {item.unresolved.length > 0 && <UnresolvedGreyZones id={item.card.id} author={item.author} unresolved={item.unresolved} live={bots[item.author]} onOpen={onOpen} onDone={onDone} />}
          {!isTask && <aside className="grid gap-3 border-t border-line pt-3">
            {item.errors.length > 0 && (
              <section aria-label={t("Before you accept")} className="flex flex-col gap-2">
                <h3 className="text-2xs font-semibold text-ink-3">{t("Before you accept")}</h3>
                {item.errors.map((e) => (
                  <p key={e} className="flex gap-2 text-xs leading-[1.35] text-ink-2">
                    <CircleAlert size={13} className="mt-px shrink-0 text-bad" /> {e}
                  </p>
                ))}
              </section>
            )}
            <ImpactPanel impact={item.impact} />
            <div className="grid gap-3 sm:grid-cols-2">
              <ReadyPanel clear={item.sections[0]} total={item.sections[1]} />
              <VerifyPanel id={item.card.id} commands={item.verify} />
            </div>
          </aside>}
        </div>
        {chat && <AskBot doc={chat} role={item.author} live={bots[item.author]} history={history} onClose={() => setChat(undefined)} />}
      </div>
      <DecisionBar id={item.card.id} canAccept={!isTask && blockedBy === null} blockedBy={isTask ? t("Approving reviewed tasks comes with bot runs.") : blockedBy} pending={answered.length} onSave={save} onDone={onDone} />
    </div>
  );
}

/** Bots waiting for a yes or no before a tool call. */
function AgentDetail({ request, onError, onApproved, artifact }: { request: ReturnType<typeof requests>[number]; onError: (e: string) => void; onApproved?: (request: PermissionRequest) => void; artifact?: string }) {
  const live = forRequest(request);
  const permission = pendingPermission(request.role, live);
  return <div className="studio-inbox-detail flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
    <header className="flex items-center gap-2 border-b border-line px-5 py-4">
      <Avatar role={request.role} size={24} />
      <h2 className="text-lg font-semibold">{ROLES[request.role].name}</h2>
      {artifact && <Pill tone="idle" mono>{artifact}</Pill>}
    </header>
    {request.kind === "question"
      ? <BotQuestions bots={{ [request.role]: live }} onError={onError} />
      : permission && live.approval && <section aria-label={t("Approvals")} className="px-5 py-4"><PermissionApproval request={permission} approval={live.approval} onApproved={onApproved} /></section>}
  </div>;
}

type Tab = "pending" | "decided";

export function InboxScreen({ now, onOpen, bots = {}, activity = [], history = [], excludeDiscoveryPm = false, initialDecision, focusedPermission, permissionArtifact, onApproved, onReturnToExecution }: { now: number; onOpen: (id: string) => void; bots?: Bots; activity?: Activity[]; history?: HistoryEntry[]; excludeDiscoveryPm?: boolean; initialDecision?: string; focusedPermission?: PermissionRequest; permissionArtifact?: string; onReturnToExecution?: (execution?: ExecutionFocus) => void; onApproved?: (request: PermissionRequest) => void }) {
  const api = useApi();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [selected, setSelected] = useState<string | null>(initialDecision ?? null);
  const [tab, setTab] = useState<Tab>("pending");
  const [query, setQuery] = useState("");
  const panel = usePanel("inbox-list", 330, 260, 560);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const next = await api.inbox();
        if (active) setItems(next);
      } catch (error) {
        if (active) setError(String(error));
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 2000);
      }
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [api, revision]);
  const agents = requests(bots, excludeDiscoveryPm);
  const selectedItem = items?.find(({ card }) => card.id === selected);
  const strict = focusedPermission && selected === initialDecision;
  const expired = strict && !permissionMatches(focusedPermission, bots[focusedPermission.role]);
  const closed = expired ? permissionRecord(focusedPermission, history) : undefined;
  const activeAgent = expired ? undefined : agents.find(({ key }) => key === selected) ?? (!strict && !selectedItem ? agents[0] : undefined);
  const current = strict || activeAgent ? undefined : selectedItem ?? items?.[0];
  const total = (items?.length ?? 0) + agents.length;
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Decision inbox")} description={t("Answer agents, review documents and assign tasks.")} breadcrumb={t("{0} pending · only you can accept", total)}>
        <label className="flex h-8 min-w-0 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-ink-2 focus-within:border-primary">
          <Search size={14} className="shrink-0" />
          <input type="search" aria-label={t("Find decisions")} value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Find documents or tasks")} className="w-44 min-w-0 bg-transparent text-xs text-ink outline-none" />
        </label>
      </Toolbar>
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="studio-inbox-layout flex min-h-0 flex-1">
        <section data-tour="inbox-list" aria-label={tab === "pending" ? t("Needs your decision") : t("Decided")} style={{ width: panel.width }} className="studio-inbox-queue relative flex min-h-0 shrink-0 flex-col border-r border-line">
          <Resizer panel={panel} edge="right" label={t("Resize list")} />
          <div className="shrink-0 border-b border-line p-2.5">
            <Segmented label={t("Decisions")} value={tab} onChange={setTab} options={[["pending", t("Pending · {0}", total)], ["decided", t("Decided")]]} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "decided"
              ? <Decided activity={activity} now={now} onOpen={onOpen} query={query} />
              : <InboxQueue items={items ?? []} agents={agents} query={query} now={now} selected={activeAgent?.key ?? current?.card.id} onSelect={setSelected} />}
          </div>
        </section>
        {tab === "pending" && (expired
          ? <section className="studio-inbox-detail flex-1 p-5">
              <div className="grid max-w-lg gap-3 rounded-xl border border-line bg-surface p-4">
                <p className="text-xs text-ink-2">{ROLES[focusedPermission.role].name}{(closed?.execution.artifact ?? permissionArtifact) && ` · ${closed?.execution.artifact ?? permissionArtifact}`}</p>
                <h2 role="status" className="font-semibold">{t(closed?.answered ? "Permission answered" : "Permission closed")}</h2>
                <p className="text-xs text-ink-2">{t("This request is no longer waiting.")}</p>
                <Button className="justify-self-start" size="sm" onClick={() => onReturnToExecution?.(closed?.execution)}>{t("Back to execution")}</Button>
              </div>
            </section>
          : activeAgent
          ? <AgentDetail key={activeAgent.key} request={activeAgent} onError={setError} onApproved={onApproved} artifact={strict ? permissionArtifact : undefined} />
          : current && (needsAssignment(current)
            ? <TaskAssignment key={current.card.id} item={current} pmRunning={Boolean(bots.pm && !["idle", "blocked"].includes(bots.pm.status))} onOpen={onOpen} onDone={load} />
            : <Detail key={current.card.id} item={current} now={now} onOpen={onOpen} onDone={load} bots={bots} history={history} />))}
      </div>
    </main>
  );
}
