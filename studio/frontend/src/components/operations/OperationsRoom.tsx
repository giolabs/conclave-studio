import {
  ArrowDown, ArrowDownUp, ArrowLeft, ArrowUpRight, Check, CircleCheck, ChevronRight, Eye,
  FileText, Inbox, MessageSquare, Pause, Pencil, Terminal, X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { explorerData } from "../../data/explorer";
import { useApi } from "../../lib/api";
import type { Bots } from "../../lib/bots";
import { ROLES, TEAM, statusName } from "../../lib/format";
import type { HistoryEntry } from "../../lib/history";
import { lang, plural, t } from "../../lib/i18n";
import { useReducedMotion } from "../../lib/motion";
import type { Activity, InboxItem, Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { Toolbar } from "../Toolbar";
import { BotText, Pill } from "../shared";
import { activityDocuments, groupOperations, timeline, type ActivityDocument, type Decision, type Entry } from "./timeline";
import { OperationsSummary, PendingActions, pendingActions } from "./OperationsSummary";
import "./operations.css";

type Drawer = { doc: ActivityDocument; back?: Decision } | { decision: Decision };
type Filter = "all" | Entry["type"];

const filters = [
  ["all", "All", null],
  ["message", "Messages", MessageSquare],
  ["operation", "Operations", Terminal],
  ["document", "Documents", FileText],
  ["result", "Results", CircleCheck],
  ["decision", "Decisions", Inbox],
  ["handoff", "Handoffs", ArrowDownUp],
] as const;

function formatTime(at: number) {
  return new Intl.DateTimeFormat(lang(), { hour: "2-digit", minute: "2-digit" }).format(at);
}

function Time({ at }: { at: number }) {
  return at > 0 ? <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(lang())}>{formatTime(at)}</time> : null;
}

export function OperationsMarkdown({ checkout, path }: { checkout: string; path: string }) {
  const [result, setResult] = useState<{ source?: string; error?: string; truncated?: boolean }>();
  useEffect(() => {
    let current = true;
    void explorerData.preview(checkout, path).then((file) => {
      if (current) setResult(file.kind === "text" ? file : { error: t("This document is unavailable.") });
    }, (error: unknown) => {
      if (current) setResult({ error: String(error) });
    });
    return () => { current = false; };
  }, [checkout, path]);
  if (!result) return <p role="status">{t("Loading document…")}</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  return <div className="prose-doc ops-markdown">
    <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
      img: () => null,
      a: ({ children }) => <span>{children}</span>,
    }}>{result.source?.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")}</Markdown>
    {result.truncated && <p>{t("Preview truncated")}</p>}
  </div>;
}

export function OperationsDocument({ checkout, file, onBack }: {
  checkout: string; file: ActivityDocument; onBack: () => void;
}) {
  return <main className="ops-reader flex min-w-0 flex-1 flex-col">
    <Toolbar title={t("Documents")} breadcrumb={file.path}>
      <button type="button" className="ops-button" onClick={onBack}><ArrowLeft size={14} />{t("Operations room")}</button>
    </Toolbar>
    <article className="ops-reader-body"><OperationsMarkdown key={file.path} checkout={checkout} path={file.path} /></article>
  </main>;
}

function DocumentCard({ doc, active, onPreview, onOpen }: {
  doc: ActivityDocument; active: boolean; onPreview: () => void; onOpen?: () => void;
}) {
  return <div className="ops-card ops-file" data-selected={active || undefined}>
    <span className="ops-card-icon" aria-hidden><FileText size={17} /></span>
    <div className="ops-file-name">
      <div>{doc.id && <code>{doc.id}</code>}<strong>{doc.title}</strong>{doc.status && <Pill tone="idle">{statusName(doc.status)}</Pill>}</div>
      <small title={doc.path}>{doc.path}</small>
    </div>
    <div className="ops-card-actions">
      <button className="ops-button" type="button" aria-pressed={active} onClick={onPreview}><Eye size={14} />{t("Preview")}</button>
      {onOpen && <button className="ops-button ops-quiet" type="button" onClick={onOpen}>{t("Open in Documents")}<ArrowUpRight size={14} /></button>}
    </div>
  </div>;
}

function ReviewActions({ item, onChanged }: { item: InboxItem; onChanged: () => void }) {
  const api = useApi();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = item.card.id;
  const blocked = item.errors[0] ?? (item.card.grey_zones > 0 ? t("Answer the open questions in the Decision inbox before accepting.") : "");
  const act = async (action: "accept" | "changes") => {
    setBusy(true);
    setError("");
    try {
      if (action === "accept") {
        if (!await api.accept(id)) return;
      } else {
        await api.requestChanges(id, note.trim());
      }
      onChanged();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };
  if (item.card.status === null) return null;
  return <>
    {blocked && <p className="ops-review-note">{blocked}</p>}
    {error && <p role="alert" className="ops-review-note">{error}</p>}
    {writing && <label className="ops-note">
      {t("What should change?")}
      <textarea value={note} onChange={(event) => setNote(event.target.value)} />
    </label>}
    <div className="ops-footer-buttons">
      <button type="button" className="ops-button ops-primary" disabled={busy || Boolean(blocked)} onClick={() => void act("accept")}><Check size={16} />{t("Accept")}</button>
      <button type="button" className="ops-button" disabled={busy || (writing && !note.trim())} onClick={() => writing ? void act("changes") : setWriting(true)}><Pencil size={15} />{t("Request changes")}</button>
    </div>
  </>;
}

function DetailDrawer({ drawer, checkout, docs, items, bots, onDrawer, onDocument, onInbox, onChanged }: {
  drawer: Drawer; checkout: string; docs: ActivityDocument[]; items: InboxItem[]; bots: Bots;
  onDrawer: (drawer: Drawer | null) => void; onDocument: (doc: ActivityDocument) => void;
  onInbox: (decision: Decision) => void; onChanged: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  const decision = "decision" in drawer ? drawer.decision : undefined;
  const item = decision?.kind === "artifact" ? items.find(({ card }) => card.id === decision.id) : undefined;
  const doc = item ? docs.find((entry) => entry.id === item.card.id) : undefined;
  const live = decision?.kind === "agent" ? bots[decision.role] : undefined;
  const questions = decision?.kind === "agent" && live?.question?.requestId === decision.request ? live.question.questions : undefined;
  const role = decision?.kind === "agent" ? decision.role : item?.author;
  const label = "doc" in drawer ? t("Preview") : t("Pending decision");
  return (
    <aside className="ops-drawer" aria-label={label} onKeyDown={(event) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); onDrawer(null); }
    }}>
      <header><span>{label}</span><button ref={close} type="button" className="ops-button ops-quiet" onClick={() => onDrawer(null)} aria-label={t("Close")}><X size={19} /></button></header>
      {"doc" in drawer ? <>
        <div className="ops-drawer-body">
          {drawer.back && <button type="button" className="ops-button ops-quiet" onClick={() => drawer.back && onDrawer({ decision: drawer.back })}><ArrowLeft size={14} />{t("Back to the decision")}</button>}
          <h2>{drawer.doc.title}</h2>
          <p className="ops-path">{drawer.doc.path}</p>
          <OperationsMarkdown key={`${drawer.doc.path}:${drawer.doc.at_ms}`} checkout={checkout} path={drawer.doc.path} />
        </div>
        <footer className="ops-footer-buttons">
          <button type="button" className="ops-button" onClick={() => onDocument(drawer.doc)}><ArrowUpRight size={16} />{t("Open in Documents")}</button>
        </footer>
      </> : <>
        <div className="ops-drawer-body">
          {role && <p className="ops-author"><Avatar role={role} size={28} /><strong>{ROLES[role].name}</strong>{item?.since_ms && <Time at={item.since_ms} />}</p>}
          <h2>{item?.card.title ?? questions?.[0]?.question ?? t("This decision is no longer pending.")}</h2>
          {questions && questions.length > 1 && <ul>{questions.slice(1).map(({ question }) => <li key={question}>{question}</li>)}</ul>}
          {doc && <section><h3>{t("Related document")}</h3><DocumentCard doc={doc} active={false} onPreview={() => onDrawer({ doc, back: drawer.decision })} /></section>}
          {item && item.impact.length > 0 && <section><h3>{t("If you accept")}</h3><ul>{item.impact.map(({ id, effect, note }, index) => <li key={`${id}:${effect}:${index}`}><code>{id}</code>{" "}{t(note)}</li>)}</ul></section>}
        </div>
        <footer>
          {item && <ReviewActions key={item.card.id} item={item} onChanged={onChanged} />}
          <button type="button" className="ops-button ops-quiet" onClick={() => onInbox(drawer.decision)}>{t("Open in Decision inbox")}<ArrowUpRight size={15} /></button>
        </footer>
      </>}
    </aside>
  );
}

interface Props {
  repo: string; checkout: string; now: number; bots: Bots; history: HistoryEntry[]; activity: Activity[];
  onDocument: (doc: ActivityDocument) => void; onInbox: (decision: Decision) => void;
  onModels: () => void; onPendingInbox: () => void; onDiscovery?: () => void;
}

export function OperationsRoom({ repo, checkout, now, bots, history, activity, onDocument, onInbox, onModels, onPendingInbox, onDiscovery }: Props) {
  const api = useApi();
  const motionReduced = useReducedMotion();
  const [snapshot, setSnapshot] = useState<{ docs: ActivityDocument[]; items: InboxItem[] }>();
  const [error, setError] = useState("");
  const [agent, setAgent] = useState<Role | "all">("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [drawer, setDrawer] = useState<Drawer | null>(null);
  const [follow, setFollow] = useState(true);
  const [since, setSince] = useState<ReadonlySet<string> | null>(null);
  const [refresh, setRefresh] = useState(0);
  const feed = useRef<HTMLDivElement>(null);
  const pendingHeading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const [docs, items] = await Promise.all([activityDocuments(), api.inbox()]);
        if (current) {
          setSnapshot((previous) => JSON.stringify(previous) === JSON.stringify({ docs, items }) ? previous : { docs, items });
          setError("");
        }
      } catch (failure) {
        if (current) setError(String(failure));
      } finally {
        if (current) timer = setTimeout(() => void load(), 3500);
      }
    }
    void load();
    return () => { current = false; clearTimeout(timer); };
  }, [api, refresh]);

  const allRows = useMemo(() => timeline(history, activity, snapshot?.docs ?? [], bots, checkout),
    [history, activity, snapshot, bots, checkout]);
  const rows = useMemo(() => allRows.filter((row) =>
    (agent === "all" || row.role === agent) && (filter === "all" || row.type === filter)), [allRows, agent, filter]);

  const visible = useMemo(() => groupOperations(rows), [rows]);
  const pending = useMemo(() => pendingActions(snapshot?.items ?? [], bots), [snapshot?.items, bots]);
  const live = TEAM.filter((role) => bots[role]?.status === "thinking" || bots[role]?.status === "working");
  const paused = TEAM.filter((role) => bots[role]?.status === "paused" || bots[role]?.status === "blocked");
  const resetTimes = paused.flatMap((role) => Object.values(bots[role]?.plan ?? {}).flatMap((limit) =>
    limit.status === "rejected" && limit.resetsAt && limit.resetsAt > now ? [limit.resetsAt] : []));
  const resetAt = resetTimes.length ? Math.max(...resetTimes) : null;
  const newCount = since ? rows.filter(({ key }) => !since.has(key)).length : 0;
  const selection = drawer && "doc" in drawer
    ? { ...drawer, doc: snapshot?.docs.find(({ path }) => path === drawer.doc.path) ?? drawer.doc }
    : drawer;

  useLayoutEffect(() => {
    if (follow && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [follow, visible, bots, drawer]);

  function changeDrawer(next: Drawer | null) {
    if (next && !drawer) trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawer(next);
    if (!next) trigger.current?.focus({ preventScroll: true });
  }

  function reviewDecision(decision: Decision) {
    if (decision.kind === "agent" && decision.requestKind === "approval") {
      onInbox(decision);
    } else {
      changeDrawer({ decision });
    }
  }

  function stopFollowing() {
    setFollow(false);
    setSince(new Set(allRows.map(({ key }) => key)));
  }

  function content(row: Entry): ReactNode {
    switch (row.type) {
      case "message":
      case "result":
      case "handoff": return <BotText text={row.text} />;
      case "document": return <DocumentCard doc={row.doc} active={Boolean(drawer && "doc" in drawer && drawer.doc.path === row.doc.path)}
        onPreview={() => changeDrawer({ doc: row.doc })} onOpen={() => onDocument(row.doc)} />;
      case "operation": return <details className="ops-card ops-group">
        <summary><ChevronRight size={14} /><Terminal size={15} />{row.actions[0]}<code>{row.actions.length}</code>{row.until > row.at && <Time at={row.until} />}</summary>
        <ul>{row.actions.map((action, index) => <li key={index}>{action}</li>)}</ul>
      </details>;
      case "decision": return <div className={row.decision ? "ops-card ops-decision" : undefined}>
        <BotText text={row.text} />
        {row.decision && <button type="button" className="ops-button ops-accent" onClick={() => row.decision && reviewDecision(row.decision)}>{row.decision.kind === "agent" && row.decision.requestKind === "approval" ? t("Review a permission") : t("Review decision")}<ChevronRight size={15} /></button>}
      </div>;
    }
  }

  return <main className="ops-room" data-drawer={Boolean(drawer) || undefined}>
    <div className="ops-main">
      <header className="ops-heading">
        <p>{repo} / {t("Workspace")}</p>
        <h1>{t("Operations room")}</h1>
        <div className="ops-heading-status">
          <span>{t("Follow the work your team records as it happens.")}</span>
          <span className="ops-status" data-live={live.length > 0 || undefined}>
            {live.length ? <i aria-hidden /> : paused.length ? <Pause size={14} /> : null}
            {live.length ? t("Live") : paused.length ? t("Paused") : t("Recorded activity")}
          </span>
        </div>
        <OperationsSummary bots={bots} docs={snapshot?.docs ?? []} history={history} pending={pending}
          onPending={() => {
            changeDrawer(null);
            requestAnimationFrame(() => pendingHeading.current?.focus());
          }}
          onReview={(doc) => doc.id && snapshot?.items.some(({ card }) => card.id === doc.id)
            ? onInbox({ kind: "artifact", id: doc.id }) : changeDrawer({ doc })} />
        <h2 className="ops-history-heading">{t("History")}</h2>
        <div className="ops-filters">
          <div className="ops-filter-row" role="group" aria-label={t("Agent")}>
            <span>{t("Agent")}</span>
            {(["all", ...TEAM] as const).map((role) => <button key={role} type="button" className="ops-button"
              aria-pressed={agent === role} onClick={() => setAgent(role)}>
              {role !== "all" && <Avatar role={role} size={19} />}{role === "all" ? t("All") : ROLES[role].short}
            </button>)}
          </div>
          <label className="ops-follow"><input type="checkbox" checked={follow} onChange={(event) => event.target.checked ? (setFollow(true), setSince(null)) : stopFollowing()} />{t("Follow latest")}</label>
          <div className="ops-filter-row" role="group" aria-label={t("Event")}>
            <span>{t("Event")}</span>
            {filters.map(([value, label, Icon]) => <button key={value} type="button" className="ops-button"
              aria-pressed={filter === value} onClick={() => setFilter(value)}>{Icon && <Icon size={14} />}{t(label)}</button>)}
          </div>
          <span className="ops-count">{plural(rows.length, "{0} event", "{0} events")}</span>
        </div>
      </header>
      <div className="ops-columns">
      <div tabIndex={0} aria-label={t("Team activity timeline")} className="ops-feed" ref={feed} onScroll={(event) => {
        const target = event.currentTarget;
        if (follow && target.scrollHeight - target.scrollTop - target.clientHeight > 32) stopFollowing();
      }}>
        {error && <p role="alert">{error}</p>}
        {!snapshot && !error && <p role="status">{t("Loading activity…")}</p>}
        {snapshot && visible.length === 0 && <p>{t("No activity matches these filters.")}</p>}
        <ol>
          {visible.map((row) => <li className="ops-entry" data-event={row.type} key={row.key}>
            {row.role ? <Avatar role={row.role} size={30} /> : <span className="ops-repo-icon"><FileText size={16} /></span>}
            <div className="ops-entry-body">
              <header><strong>{row.role ? ROLES[row.role].short : t("Repository")}</strong><span>{row.label}</span>{row.artifact && <code className="ops-artifact">{row.artifact}</code>}<Time at={row.at} /></header>
              {content(row)}
            </div>
          </li>)}
          {!motionReduced && (filter === "all" || filter === "message") && live.filter((role) => (agent === "all" || role === agent) && bots[role]?.streaming).map((role) =>
            <li className="ops-entry" key={`stream-${role}`}><Avatar role={role} size={30} /><div className="ops-entry-body">
              <header><strong>{ROLES[role].name}</strong><span>{t("Live")}</span></header><BotText text={bots[role]?.streaming ?? ""} />
            </div></li>)}
        </ol>
        {paused.length > 0 && <section className="ops-paused">
          <Pause size={19} /><div><h2>{t("Agent activity paused")}</h2>
            {paused.map((role) => <p key={role}><strong>{ROLES[role].name}</strong> · {bots[role]?.action ?? t("Paused")}</p>)}
            {resetAt && <p>{t("Reported limit resets by {0}.", new Intl.DateTimeFormat(lang(), { dateStyle: "medium", timeStyle: "short" }).format(resetAt))}</p>}
            <div className="ops-card-actions">
              {onDiscovery && <button type="button" className="ops-button ops-accent" onClick={onDiscovery}>{t("Back to Discovery")}</button>}
              <button type="button" className="ops-button" onClick={onModels}>{t("View agent usage")}</button>
            </div>
          </div>
        </section>}
      </div>
      {!drawer && <PendingActions pending={pending} heading={pendingHeading} onReview={reviewDecision} onOpenInbox={onPendingInbox} />}
      </div>
      {!follow && <button type="button" className="ops-button ops-jump ops-accent" onClick={() => { setFollow(true); setSince(null); }}>
        <ArrowDown size={15} />{t("Back to latest")}{newCount > 0 && <strong>{t("{0} new", newCount)}</strong>}
      </button>}
    </div>
    {selection && <DetailDrawer drawer={selection} checkout={checkout} docs={snapshot?.docs ?? []} items={snapshot?.items ?? []}
      bots={bots} onDrawer={changeDrawer} onDocument={onDocument} onInbox={onInbox}
      onChanged={() => { changeDrawer(null); setRefresh((value) => value + 1); }} />}
  </main>;
}
