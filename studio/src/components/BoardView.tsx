import { ChevronRight } from "lucide-react";
import { useRef } from "react";
import { useFlip, useReducedMotion } from "../lib/motion";
import { ROLES, STAGE_LABELS } from "../lib/format";
import type { BoardCard, Stage } from "../lib/types";
import { STAGES } from "../lib/types";
import { Avatar } from "./Avatar";
import type { Bots } from "../lib/bots";
import type { BotStatus, DocRow } from "../lib/types";
import { Pill } from "./ui";


/** Who works on the card now: the holder, or the implementer once a task is assigned. */
function owner(card: BoardCard) {
  return card.stage === "done" && card.implementer ? card.implementer : card.holder;
}

function cardStatus(card: BoardCard): string {
  if (card.stage === "done") return card.status === "accepted" ? "Accepted" : "Done";
  if (card.grey_zones > 0) return `${card.grey_zones} grey zone${card.grey_zones === 1 ? "" : "s"}`;
  return card.status ?? ROLES[card.holder].name;
}

const DOT: Partial<Record<BotStatus, string>> = {
  thinking: "border-[1.5px] border-busy busy-dot",
  working: "border-[1.5px] border-busy busy-dot",
  blocked: "bg-bad",
  paused: "bg-idle",
};

interface CardProps {
  card: BoardCard;
  onOpen?: (id: string) => void;
  reduced?: boolean;
  /** What the card's owner is doing right now. */
  live?: BotStatus;
}

export function Card({ card, onOpen, reduced = false, live = "idle" }: CardProps) {
  const dot = card.needs_you ? "bg-needs-po" : DOT[live];
  const border = card.needs_you ? "border-needs-po" : "border-line";
  // Tasks have no document of their own (status is null).
  const open = onOpen && card.status !== null ? () => onOpen(card.id) : undefined;
  return (
    <article
      data-testid={`card-${card.id}`}
      data-flip-id={card.id}
      data-needs-you={card.needs_you}
      data-pulse={card.needs_you && !reduced}
      onClick={open}
      onKeyDown={(e) => e.key === "Enter" && open?.()}
      tabIndex={open ? 0 : undefined}
      className={`flex shrink-0 flex-col gap-1.5 rounded-[9px] border bg-surface p-2 ${border} ${card.needs_you ? "needs-po" : ""} ${open ? "cursor-pointer hover:border-line-strong" : ""}`}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10.5px] text-ink-2">{card.id}</span>
        {dot && <span data-testid={`card-dot-${card.id}`} className={`h-[7px] w-[7px] rounded-full ${dot}`} />}
      </div>
      <h3 className="text-xs leading-[1.3] font-medium text-ink">{card.title}</h3>
      <div className="flex items-center gap-1.5">
        <Avatar role={owner(card)} size={16} />
        {card.needs_you ? <Pill tone="needs-po">Needs you</Pill> : <span className="text-[10.5px] text-ink-2 first-letter:uppercase">{cardStatus(card)}</span>}
      </div>
    </article>
  );
}

function Column({ stage, cards, onOpen, reduced, bots }: { stage: Stage; cards: BoardCard[]; onOpen?: (id: string) => void; reduced: boolean; bots: Bots }) {
  return (
    <section aria-label={STAGE_LABELS[stage]} className="flex min-w-[126px] flex-1 flex-col gap-2 overflow-y-auto rounded-xl bg-subtle p-1.5">
      <header className="flex items-center gap-1.5 px-2 pt-1 pb-0.5">
        <h2 className="text-xs font-semibold text-ink">{STAGE_LABELS[stage]}</h2>
        <span className="font-mono text-[11px] text-ink-3">{cards.length}</span>
        <span className="flex-1" />
        <ChevronRight size={12} className="text-ink-3" />
      </header>
      {cards.map((c) => (
        <Card key={c.id} card={c} onOpen={onOpen} reduced={reduced} live={bots[owner(c)]?.status} />
      ))}
    </section>
  );
}

/** The row above the columns: how much is done, and what needs attention. */
const DAY_MS = 86_400_000;

/** "Day 4 of 12" for a sprint with both dates, counting the first and the last day. */
export function sprintDay(sprint: DocRow, now: number): string | null {
  const start = Date.parse(sprint.start ?? "");
  const end = Date.parse(sprint.end ?? "");
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  const total = Math.round((end - start) / DAY_MS) + 1;
  const day = Math.min(total, Math.max(1, Math.floor((now - start) / DAY_MS) + 1));
  return `Day ${day} of ${total}`;
}

interface SummaryProps {
  cards: BoardCard[];
  bots?: Bots;
  /** The active sprint, named on the left when there is one. */
  sprint?: DocRow;
  now?: number;
}

export function Summary({ cards, bots = {}, sprint, now = Date.now() }: SummaryProps) {
  const needYou = cards.filter((c) => c.needs_you).length;
  const inProgress = cards.filter((c) => c.stage === "code" || c.stage === "review").length;
  const blocked = Object.values(bots).filter((b) => b?.status === "blocked").length;
  const done = cards.filter((c) => c.stage === "done").length;
  const share = cards.length ? Math.round((done / cards.length) * 100) : 0;
  return (
    <div className="flex h-11 shrink-0 items-center gap-2.5 overflow-hidden px-6 text-xs whitespace-nowrap">
      {sprint && <span className="min-w-0 truncate font-semibold text-ink">{sprint.title}</span>}
      {sprint && sprintDay(sprint, now) && <span className="text-ink-2">{sprintDay(sprint, now)}</span>}
      <span className={sprint ? "text-ink-2" : "font-semibold text-ink"}>{cards.length} cards</span>
      <span className="text-ink-2">{done} done</span>
      <span role="progressbar" aria-label="Done" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-1 w-[120px] shrink-0 overflow-hidden rounded-full bg-hover">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${share}%` }} />
      </span>
      <span className="flex-1" />
      {needYou > 0 && <Pill tone="needs-po">{`${needYou} need${needYou === 1 ? "s" : ""} you`}</Pill>}
      {blocked > 0 && <Pill tone="bad">{`${blocked} blocked`}</Pill>}
      {inProgress > 0 && <Pill tone="busy">{`${inProgress} in progress`}</Pill>}
    </div>
  );
}

/** The same cards as one table, for when the PO wants to scan instead of see the flow. */
function ListView({ cards, onOpen }: { cards: BoardCard[]; onOpen?: (id: string) => void }) {
  const th = "h-[34px] font-semibold";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
      <table aria-label="Cards" className="w-full table-fixed text-left text-xs">
        <thead className="sticky top-0 border-b border-line bg-toolbar text-[11px] text-ink-3 backdrop-blur">
          <tr>
            <th className={`${th} w-[150px] pl-6`}>ID</th>
            <th className={th}>Title</th>
            <th className={`${th} w-[90px]`}>Stage</th>
            <th className={`${th} w-[160px]`}>Owner</th>
            <th className={`${th} w-[140px] pr-6`}>Status</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => {
            const open = onOpen && c.status !== null ? () => onOpen(c.id) : undefined;
            return (
              <tr key={c.id} onClick={open} className={`h-9 border-b border-line ${open ? "cursor-pointer hover:bg-hover" : ""}`}>
                <td className="pl-6 font-mono text-[11px] font-semibold text-ink">{c.id}</td>
                <td className="truncate pr-3 text-[12.5px] font-medium text-ink">{c.title}</td>
                <td className="text-ink-2">{STAGE_LABELS[c.stage]}</td>
                <td>
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <Avatar role={owner(c)} size={16} /> {ROLES[owner(c)].name}
                  </span>
                </td>
                <td className="pr-6">{c.needs_you ? <Pill tone="needs-po">Needs you</Pill> : <span className="inline-block text-ink-2 first-letter:uppercase">{cardStatus(c)}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface BoardProps {
  cards: BoardCard[];
  onOpen?: (id: string) => void;
  bots?: Bots;
  layout?: "board" | "list";
  sprint?: DocRow;
  now?: number;
}

export function BoardView({ cards, onOpen, bots = {}, layout = "board", sprint, now }: BoardProps) {
  const reduced = useReducedMotion();
  const columns = useRef<HTMLDivElement>(null);
  // Slide a card to its new column when its stage changes.
  useFlip(columns, reduced, [cards.map((c) => `${c.id}:${c.stage}`).join("|")]);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <Summary cards={cards} bots={bots} sprint={sprint} now={now} />
      {layout === "list" && <ListView cards={cards} onOpen={onOpen} />}
      <div ref={columns} className={`min-h-0 flex-1 gap-2 overflow-x-auto px-6 pb-6 ${layout === "list" ? "hidden" : "flex"}`}>
        {STAGES.map((s) => (
          <Column key={s} stage={s} cards={cards.filter((c) => c.stage === s)} onOpen={onOpen} reduced={reduced} bots={bots} />
        ))}
      </div>
    </div>
  );
}
