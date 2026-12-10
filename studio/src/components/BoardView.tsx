import { ChevronRight } from "lucide-react";
import { useRef } from "react";
import { useFlip, useReducedMotion } from "../lib/motion";
import { ROLES, STAGE_LABELS } from "../lib/format";
import type { BoardCard, Stage } from "../lib/types";
import { STAGES } from "../lib/types";
import { Avatar } from "./Avatar";
import type { Bots } from "../lib/bots";
import type { BotStatus } from "../lib/types";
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
export function Summary({ cards, bots = {} }: { cards: BoardCard[]; bots?: Bots }) {
  const needYou = cards.filter((c) => c.needs_you).length;
  const inProgress = cards.filter((c) => c.stage === "code" || c.stage === "review").length;
  const blocked = Object.values(bots).filter((b) => b?.status === "blocked").length;
  const done = cards.filter((c) => c.stage === "done").length;
  const share = cards.length ? Math.round((done / cards.length) * 100) : 0;
  return (
    <div className="flex h-11 shrink-0 items-center gap-2.5 px-6 text-xs">
      <span className="font-semibold text-ink">{cards.length} cards</span>
      <span className="text-ink-2">{done} done</span>
      <span role="progressbar" aria-label="Done" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-1 w-[120px] overflow-hidden rounded-full bg-hover">
        <span className="block h-full rounded-full bg-accent" style={{ width: `${share}%` }} />
      </span>
      <span className="flex-1" />
      {needYou > 0 && <Pill tone="needs-po">{`${needYou} need${needYou === 1 ? "s" : ""} you`}</Pill>}
      {blocked > 0 && <Pill tone="bad">{`${blocked} blocked`}</Pill>}
      {inProgress > 0 && <Pill tone="busy">{`${inProgress} in progress`}</Pill>}
    </div>
  );
}

export function BoardView({ cards, onOpen, bots = {} }: { cards: BoardCard[]; onOpen?: (id: string) => void; bots?: Bots }) {
  const reduced = useReducedMotion();
  const columns = useRef<HTMLDivElement>(null);
  // Slide a card to its new column when its stage changes.
  useFlip(columns, reduced, [cards.map((c) => `${c.id}:${c.stage}`).join("|")]);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <Summary cards={cards} bots={bots} />
      <div ref={columns} className="flex min-h-0 flex-1 gap-2 px-6 pb-6">
        {STAGES.map((s) => (
          <Column key={s} stage={s} cards={cards.filter((c) => c.stage === s)} onOpen={onOpen} reduced={reduced} bots={bots} />
        ))}
      </div>
    </div>
  );
}
