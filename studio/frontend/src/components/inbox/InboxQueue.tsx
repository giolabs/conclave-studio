import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { BotLive, Bots } from "../../lib/bots";
import { ROLES, TEAM, ago } from "../../lib/format";
import { plural, t } from "../../lib/i18n";
import type { InboxItem, Role } from "../../lib/types";
import { Pill } from "../shared";

type RequestKind = "approval" | "question";

export function requestKey(role: Role, request: string, kind: RequestKind): string {
  return `agent:${role}:${kind}:${request}`;
}

export function requests(bots: Bots, excludeDiscoveryPm: boolean) {
  return TEAM.flatMap((role) => {
    const live = bots[role];
    if (!live) return [];
    const kinds: RequestKind[] = ["approval", "question"];
    return kinds.flatMap((kind) => {
      const request = live[kind];
      if (!request || (kind === "question" && excludeDiscoveryPm && role === "pm")) return [];
      return [{
        key: requestKey(role, request.requestId, kind), role, kind, live,
        title: live.approval && kind === "approval" ? live.approval.action : live.question?.questions[0]?.question ?? t("Asks you a question"),
      }];
    });
  });
}

export type AgentRequest = ReturnType<typeof requests>[number];

export function forRequest({ live, kind }: AgentRequest): BotLive {
  return { ...live, approval: kind === "approval" ? live.approval : null, question: kind === "question" ? live.question : null };
}

export function needsAssignment({ card }: InboxItem): boolean {
  return card.stage === "tasks" && card.status === null && card.holder === "po";
}

export function matchesInbox(query: string, ...fields: (string | null | undefined)[]): boolean {
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const content = normalize(fields.filter(Boolean).join(" "));
  return normalize(query).trim().split(/\s+/).every((part) => content.includes(part));
}

function Accordion({ title, meta, children, open, onToggle, attention = false, group = false }: {
  title: string; meta: string; children: ReactNode; open: boolean; onToggle: () => void; attention?: boolean; group?: boolean;
}) {
  const id = useId();
  const Icon = open ? ChevronDown : ChevronRight;
  return <div className={group ? "rounded-lg border border-line bg-subtle p-1" : ""}>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}
      className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-hover ${open && !group ? "bg-subtle" : ""}`}>
      <Icon size={14} className="shrink-0 text-ink-2" />
      <span className="grid min-w-0 flex-1 gap-0.5 text-xs font-semibold">
        {title}
        {group && <span className="text-2xs font-normal text-ink-2">{meta}</span>}
      </span>
      {!group && <Pill tone={attention ? "needs-po" : "idle"}>{meta}</Pill>}
    </button>
    <div id={id} hidden={!open}>{children}</div>
  </div>;
}

function Entry({ id, title, selected, onPick, note, age }: {
  id: string; title: string; selected: boolean; onPick: () => void; note?: string; age?: string;
}) {
  return <li>
    <button type="button" aria-current={selected} onClick={onPick}
      className={`grid w-full min-w-0 gap-1 rounded-lg border px-2.5 py-1.5 text-left ${selected ? "border-primary/50 bg-primary-soft" : "border-line bg-surface hover:bg-hover"}`}>
      <span className="flex items-start justify-between gap-2 text-2xs font-semibold text-ink-2">
        <span>{id}</span>{age && <span className="text-ink-3">{age}</span>}
      </span>
      <span className="flex min-w-0 items-baseline justify-between gap-1">
        <span className="truncate text-xs text-ink" title={title}>{title.replaceAll("`", "")}</span>
        {note && <span className="shrink-0 text-2xs text-ink-2">{note}</span>}
      </span>
    </button>
  </li>;
}

export function InboxQueue({ items, agents, query, selected, now, onSelect }: {
  items: InboxItem[]; agents: AgentRequest[]; query: string; selected?: string; now: number;
  onSelect: (id: string) => void;
}) {
  const [openState, setOpenState] = useState<Record<string, boolean>>({});
  const [queryState, setQueryState] = useState({ query, open: {} as Record<string, boolean> });
  const searching = Boolean(query.trim());
  const state = searching ? (queryState.query === query ? queryState.open : {}) : openState;
  function disclosure(id: string, initially: boolean) {
    const open = state[id] ?? (searching || initially);
    return { open, onToggle: () => searching
      ? setQueryState({ query, open: { ...state, [id]: !open } })
      : setOpenState((previous) => ({ ...previous, [id]: !open })) };
  }
  const visibleAgents = agents.filter(({ role, title }) => matchesInbox(query, ROLES[role].name, title));
  const groups = new Map<string, { title: string; items: InboxItem[] }>();
  const docs = [];
  for (const item of items) {
    const { card, task } = item;
    if (!matchesInbox(query, card.id, card.title, task?.spec_title)) continue;
    if (!needsAssignment(item)) {
      docs.push(item);
      continue;
    }
    const specId = task?.spec_id ?? card.id.split(" · ")[0];
    const name = task?.spec_title?.startsWith(`${specId}:`) ? task.spec_title.slice(specId.length + 1).trim() : task?.spec_title;
    const group = groups.get(specId) ?? { title: name ? `${specId} · ${name}` : specId, items: [] };
    group.items.push(item);
    groups.set(specId, group);
  }
  const taskCount = [...groups.values()].reduce((count, group) => count + group.items.length, 0);
  const entry = (item: InboxItem, compact = false) => {
    const { card, review } = item;
    const id = compact ? card.id.split(" · ").at(-1) ?? card.id : card.id;
    const note = card.grey_zones > 0 ? plural(card.grey_zones, "{0} grey zone", "{0} grey zones")
      : review?.patch ? t("Review changes") : undefined;
    return <Entry key={card.id} id={id} title={card.title} note={note} age={item.since_ms === null ? undefined : ago(item.since_ms, now)} selected={card.id === selected} onPick={() => onSelect(card.id)} />;
  };
  return <div className="grid gap-2 p-2.5">
    {(!searching || visibleAgents.length > 0) && <Accordion title={t("Agents waiting")} meta={String(visibleAgents.length)} attention={visibleAgents.length > 0}
      {...disclosure("agents", visibleAgents.some(({ key }) => key === selected))}>
      <ul className="mt-1 grid gap-1.5">
        {visibleAgents.map(({ key, role, kind, title }) =>
          <Entry key={key} id={ROLES[role].name} title={title} note={kind === "approval" ? t("Permission request") : t("Question")}
            selected={key === selected} onPick={() => onSelect(key)} />)}
      </ul>
    </Accordion>}
    {(!searching || docs.length > 0) && <Accordion title={t("Documents to review")} meta={String(docs.length)} {...disclosure("documents", docs.length > 0)}>
      <ul className="mt-1 grid gap-1.5">{docs.map((item) => entry(item))}</ul>
    </Accordion>}
    {(!searching || taskCount > 0) && <Accordion title={t("Tasks to assign")} meta={String(taskCount)} {...disclosure("tasks", taskCount > 0)}>
      <div className="mt-1 grid gap-1.5">
        {[...groups].map(([id, group]) => <Accordion key={id} title={group.title} meta={plural(group.items.length, "{0} task to assign", "{0} tasks to assign")}
          group {...disclosure(`spec:${id}`, group.items.some(({ card }) => card.id === selected))}>
          <ul className="mt-1 grid gap-1">{group.items.map((item) => entry(item, true))}</ul>
        </Accordion>)}
      </div>
    </Accordion>}
    {visibleAgents.length + docs.length + taskCount === 0 && <p className="px-2 py-2 text-xs text-ink-2">
      {searching ? t("No matching decisions.") : t("Nothing waits for you. Bots hand you work here when it needs a decision.")}
    </p>}
  </div>;
}
