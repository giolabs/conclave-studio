import { ArrowUpRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { ROLES, ago } from "../lib/format";
import type { InboxItem } from "../lib/types";
import { Avatar } from "./Avatar";
import type { Bots } from "../lib/bots";
import type { Role } from "../lib/types";
import { Approval } from "./BotScreen";
import { DecisionBar, QuestionCard, VerifyPanel } from "./Decide";
import { Toolbar } from "./Toolbar";

function greyLabel(n: number): string {
  return `${n} grey zone${n === 1 ? "" : "s"}`;
}

function ListItem({ item, selected, now, onSelect }: { item: InboxItem; selected: boolean; now: number; onSelect: () => void }) {
  return (
    <li>
      <button onClick={onSelect} aria-current={selected} className={`flex w-full border-b border-line text-left ${selected ? "bg-accent-soft" : ""}`}>
        <span className={`w-[3px] self-stretch ${selected ? "bg-accent" : ""}`} />
        <span className="flex flex-1 flex-col gap-[5px] py-2.5 pr-4 pl-[13px]">
          <span className="flex text-[11px] font-semibold text-ink">
            <span className="flex-1">{item.card.id}</span>
            {item.since_ms !== null && <span className="text-[10.5px] font-normal text-ink-3">{ago(item.since_ms, now)}</span>}
          </span>
          <span className="text-[13px] font-medium text-ink">{item.card.title}</span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
            <Avatar role={item.author} size={16} />
            <span className="flex-1">{ROLES[item.author].name}</span>
            {item.card.grey_zones > 0 && <span className="rounded bg-needs-po-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-needs-po">{greyLabel(item.card.grey_zones)}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function Detail({ item, onOpen, onDone }: { item: InboxItem; onOpen: (id: string) => void; onDone: () => void }) {
  const api = useApi();
  const [picked, setPicked] = useState<Record<number, string>>({});
  const isTask = item.card.status === null;
  const blockedBy = item.errors[0] ?? (item.card.grey_zones > 0 ? `Answer the ${greyLabel(item.card.grey_zones)} before accepting.` : null);
  const save = async (note: string) => {
    for (const q of item.questions) {
      const key = picked[q.line];
      if (key) await api.answer(item.card.id, q.line, key, note.trim() || null);
    }
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <div className="flex max-w-[682px] flex-1 flex-col gap-6 px-6 py-5">
          <header className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold">{item.card.id}</span>
              {item.card.status && <span className="rounded bg-needs-po-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-needs-po capitalize">{item.card.status}</span>}
              <span className="flex-1" />
              {!isTask && (
                <button onClick={() => onOpen(item.card.id)} className="flex items-center gap-1 text-ink-2 hover:text-ink">
                  Open document <ArrowUpRight size={12} />
                </button>
              )}
            </div>
            <h2 className="text-[22px] font-semibold">{item.card.title}</h2>
            <p className="flex items-center gap-[7px] text-xs text-ink-2">
              <Avatar role={item.author} size={18} /> {ROLES[item.author].name} handed this to you
            </p>
          </header>
          {!isTask && (
            <div className="flex items-center border-b border-line pb-2 text-[13px] font-semibold">
              <span className="flex-1">Grey zones</span>
              <span className="text-[11.5px] font-normal text-ink-2">{item.questions.length === 0 ? "none open" : `${item.questions.length} open`}</span>
            </div>
          )}
          {item.questions.map((q, i) => (
            <QuestionCard key={q.line} q={q} n={i + 1} picked={picked[q.line]} onPick={(k) => setPicked((p) => ({ ...p, [q.line]: k }))} />
          ))}
        </div>
        {!isTask && (
          <aside className="w-[260px] shrink-0 border-l border-line bg-subtle px-4 py-5">
            <VerifyPanel id={item.card.id} commands={item.verify} />
          </aside>
        )}
      </div>
      <DecisionBar id={item.card.id} canAccept={!isTask && blockedBy === null} blockedBy={isTask ? "Approving reviewed tasks comes with bot runs." : blockedBy} pending={Object.keys(picked).length} onSave={save} onDone={onDone} />
    </div>
  );
}

/** Bots waiting for a yes or no before a tool call. */
function Approvals({ bots, onError }: { bots: Bots; onError: (e: string) => void }) {
  const waiting = (Object.entries(bots) as [Role, NonNullable<Bots[Role]>][]).filter(([, b]) => b.approval);
  if (waiting.length === 0) return null;
  return (
    <section aria-label="Approvals" className="flex flex-col gap-2 border-b border-line px-6 py-3">
      {waiting.map(([role, live]) => (
        <Approval key={role} role={role} live={live} onError={onError} />
      ))}
    </section>
  );
}

export function InboxScreen({ now, onOpen, bots = {} }: { now: number; onOpen: (id: string) => void; bots?: Bots }) {
  const api = useApi();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.inbox().then(setItems, (e: unknown) => setError(String(e)));
  }, [api]);
  useEffect(load, [load]);
  const current = items?.find((i) => i.card.id === selected) ?? items?.[0];
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title="Decision inbox" breadcrumb={`${items?.length ?? 0} pending · only you can accept`} />
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <Approvals bots={bots} onError={setError} />
      <div className="flex min-h-0 flex-1">
        <section aria-label="Needs your decision" className="w-[330px] shrink-0 overflow-y-auto border-r border-line">
          <h2 className="flex gap-1.5 px-4 pt-3.5 pb-1.5 text-[11px] font-semibold text-ink-3">
            Needs your decision <span className="font-normal">{items?.length ?? 0}</span>
          </h2>
          <ul>
            {items?.map((i) => (
              <ListItem key={i.card.id} item={i} now={now} selected={i === current} onSelect={() => setSelected(i.card.id)} />
            ))}
          </ul>
          {items?.length === 0 && <p className="px-4 py-6 text-xs text-ink-3">Nothing waits for you. Bots hand you work here when it needs a decision.</p>}
        </section>
        {current && <Detail key={current.card.id} item={current} onOpen={onOpen} onDone={load} />}
      </div>
    </main>
  );
}
