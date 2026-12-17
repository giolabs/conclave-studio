import { ArrowUpRight, ChevronRight, Copy, Ellipsis, FolderOpen, GitCommitHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useFlip, useReducedMotion } from "../lib/motion";
import { ROLES, STAGE_LABELS, statusName } from "../lib/format";
import type { BoardCard, Stage } from "../lib/types";
import { STAGES } from "../lib/types";
import { taskReference } from "../lib/permissions";
import { StartImplementation, type TaskControls } from "./StartImplementation";
import { InitialCommit } from "./InitialCommit";
import { Avatar } from "./Avatar";
import { graphiteEnabled } from "./graphite/TitleBar";
import type { Bots } from "../lib/bots";
import type { BotStatus, DocRow } from "../lib/types";
import { Pill } from "./shared";
import { plural, t } from "../lib/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

/** Who works on the card now: the holder, or the implementer once a task is assigned. */
function owner(card: BoardCard) {
  return card.stage === "done" && card.implementer ? card.implementer : card.holder;
}

function isAssigned(card: BoardCard) {
  return card.stage === "tasks" && card.implementer != null && card.id.includes(" · T");
}

function cardStatus(card: BoardCard): string {
  if (isAssigned(card)) return t("Assigned · ready to start");
  if (card.stage === "done") return card.status === "accepted" ? t("Accepted") : t("Done");
  if (card.grey_zones > 0) return plural(card.grey_zones, "{0} grey zone", "{0} grey zones");
  return card.status ? statusName(card.status) : ROLES[card.holder].name;
}

const DOT: Partial<Record<BotStatus, string>> = {
  thinking: "border-[1.5px] border-busy busy-dot",
  working: "border-[1.5px] border-busy busy-dot",
  blocked: "bg-bad",
  paused: "bg-idle",
};

type Reveal = (id: string, trigger: HTMLElement) => void;

function CardFilesMenu({ id, open, onOpenChange, onDocument, onReveal }: {
  id: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onDocument: () => void;
  onReveal: Reveal;
}) {
  const menu = useRef<HTMLButtonElement>(null);
  const transferFocus = useRef(false);
  const [localOpen, setLocalOpen] = useState(false);
  const setOpen = onOpenChange ?? setLocalOpen;
  return (
    <Popover open={open ?? localOpen} onOpenChange={setOpen}>
      <PopoverTrigger ref={menu} type="button" className="studio-card-file-menu"
        aria-label={t("Actions for {0}", id)} onClick={(event) => event.stopPropagation()}>
        <Ellipsis size={15} />
      </PopoverTrigger>
      <PopoverContent align="end" finalFocus={() => {
        const target = transferFocus.current ? false : menu.current;
        transferFocus.current = false;
        return target;
      }} className="studio-card-file-popover" onClick={(event) => event.stopPropagation()}>
        <button type="button" onClick={() => { setOpen(false); onDocument(); }}><ArrowUpRight size={14} />{t("Open document")}</button>
        <button type="button" onClick={() => { if (!menu.current) return;
          transferFocus.current = true;
          setOpen(false);
          onReveal(id, menu.current); }}><FolderOpen size={14} />{t("Show in file explorer")}</button>
        <button type="button" onClick={() => {
          void navigator.clipboard.writeText(id).then(() => setOpen(false), () => {});
        }}><Copy size={14} />{t("Copy ID")}</button>
      </PopoverContent>
    </Popover>
  );
}

type TaskLinksProps = { card: BoardCard; onOpen?: (id: string) => void; onTaskExecution?: (card: BoardCard) => void };

function TaskLinks({ card, onOpen, onTaskExecution }: TaskLinksProps) {
  if (card.status !== null || !taskReference(card.id)) return null;
  return <div className="flex flex-wrap gap-x-2 text-2xs text-primary-text">
    {onTaskExecution && card.stage !== "tasks" && <button type="button" className="hover:underline" onClick={() => onTaskExecution(card)}>{t("View execution")}</button>}
    {onOpen && <button type="button" className="hover:underline" onClick={() => onOpen(card.id)}>{t("Open SPEC")}</button>}
  </div>;
}

interface CardProps {
  card: BoardCard;
  onTaskExecution?: TaskLinksProps["onTaskExecution"];
  onOpen?: (id: string) => void;
  reduced?: boolean;
  onReveal?: Reveal;
  /** What the card's owner is doing right now. */
  live?: BotStatus;
  taskControls?: TaskControls;
}

export function Card({ card, onOpen, onReveal, reduced = false, live = "idle", taskControls, onTaskExecution }: CardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dot = card.needs_you ? "bg-needs-po" : DOT[live];
  const border = card.needs_you ? "border-needs-po" : "border-line";
  // Tasks have no document of their own (status is null).
  const open = onOpen && card.status !== null ? () => onOpen(card.id) : undefined;
  return (
    <article
      data-testid={`card-${card.id}`}
      data-task-row={card.id}
      data-flip-id={card.id}
      data-needs-you={card.needs_you}
      data-pulse={card.needs_you && !reduced}
      onClick={open}
      onKeyDown={(e) => { if (e.target === e.currentTarget && e.key === "Enter") open?.(); }}
      onContextMenu={onReveal && open ? (event) => { event.preventDefault(); setMenuOpen(true); } : undefined}
      tabIndex={open ? 0 : undefined}
      className={`flex shrink-0 flex-col gap-1.5 rounded-lg border bg-surface p-2 ${border} ${card.needs_you ? "needs-po" : ""} ${open ? "cursor-pointer hover:border-line-strong" : ""}`}
    >
      <div className="flex items-center justify-between">
        <span className="min-w-0 truncate font-mono text-2xs text-ink-2">{card.id}</span>
        <span className="flex shrink-0 items-center gap-1">
          {dot && <span data-testid={`card-dot-${card.id}`} className={`h-[7px] w-[7px] rounded-full ${dot}`} />}
          {onReveal && open && <CardFilesMenu id={card.id} open={menuOpen} onOpenChange={setMenuOpen} onDocument={open}
            onReveal={onReveal} />}
        </span>
      </div>
      <h3 title={card.stage === "tasks" ? card.title : undefined}
        className={`text-xs leading-[1.3] font-medium [overflow-wrap:anywhere] text-ink ${card.stage === "tasks" ? "line-clamp-3" : ""}`}>{card.title}</h3>
      <div className="flex items-center gap-1.5">
        <Avatar role={owner(card)} size={graphiteEnabled() ? 21 : 16} />
        {card.needs_you ? <Pill tone="needs-po">{t("Needs you")}</Pill> : <span className="text-2xs text-ink-2 first-letter:uppercase">{cardStatus(card)}</span>}
      </div>
      <TaskLinks card={card} onOpen={onOpen} onTaskExecution={onTaskExecution} />
      {taskControls && isAssigned(card) && <StartImplementation id={card.id} controls={taskControls} status={live} />}
    </article>
  );
}

function Column({ onTaskExecution, stage, cards, onOpen, onReveal, reduced, bots, taskControls }: { onTaskExecution?: TaskLinksProps["onTaskExecution"]; stage: Stage; cards: BoardCard[]; onOpen?: (id: string) => void; onReveal?: Reveal; reduced: boolean; bots: Bots; taskControls?: TaskControls }) {
  return (
    <section aria-label={STAGE_LABELS[stage]} className="scroll-quiet flex w-0 min-w-[104px] flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto rounded-xl bg-subtle p-1.5">
      <header className="flex items-center gap-1.5 px-2 pt-1 pb-0.5">
        <h2 className="text-xs font-semibold text-ink">{STAGE_LABELS[stage]}</h2>
        <span className="font-mono text-2xs text-ink-3">{cards.length}</span>
        <span className="flex-1" />
        <ChevronRight size={12} className="text-ink-3" />
      </header>
      {cards.map((c) => (
        <Card key={c.id} onTaskExecution={onTaskExecution} card={c} onOpen={onOpen} onReveal={onReveal} reduced={reduced} live={bots[owner(c)]?.status} taskControls={taskControls} />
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
  return t("Day {0} of {1}", day, total);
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
      <span className={sprint ? "text-ink-2" : "font-semibold text-ink"}>{plural(cards.length, "{0} card", "{0} cards")}</span>
      <span className="text-ink-2">{t("{0} done", done)}</span>
      <span role="progressbar" aria-label={t("Done")} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-1 w-[120px] shrink-0 overflow-hidden rounded-full bg-hover">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
      </span>
      <span className="flex-1" />
      {needYou > 0 && <Pill tone="needs-po">{plural(needYou, "{0} needs you", "{0} need you")}</Pill>}
      {blocked > 0 && <Pill tone="bad">{t("{0} blocked", blocked)}</Pill>}
      {inProgress > 0 && <Pill tone="busy">{t("{0} in progress", inProgress)}</Pill>}
    </div>
  );
}

/** The same cards as one table, for when the PO wants to scan instead of see the flow. */
function ListView({ onTaskExecution, cards, onOpen, onReveal, bots, taskControls }: { onTaskExecution?: TaskLinksProps["onTaskExecution"]; cards: BoardCard[]; onOpen?: (id: string) => void; onReveal?: Reveal; bots: Bots; taskControls?: TaskControls }) {
  const th = "h-[34px] font-semibold";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
      <table aria-label={t("Cards")} className="w-full table-fixed text-left text-xs">
        <thead className="sticky top-0 border-b border-line bg-toolbar text-2xs text-ink-3">
          <tr>
            <th className={`${th} w-[150px] pl-6`}>ID</th>
            <th className={th}>{t("Title")}</th>
            <th className={`${th} w-[90px]`}>{t("Stage")}</th>
            <th className={`${th} w-[160px]`}>{t("Owner")}</th>
            <th className={`${th} w-[140px] pr-6`}>{t("Status")}</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => {
            const open = onOpen && c.status !== null ? () => onOpen(c.id) : undefined;
            return (
              <tr key={c.id} data-task-row={c.id} onClick={open} className={`h-9 border-b border-line ${open ? "cursor-pointer hover:bg-hover" : ""}`}>
                <td className="pl-6 font-mono text-2xs font-semibold text-ink">{c.id}</td>
                <td className="pr-3 text-sm font-medium text-ink">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    <TaskLinks card={c} onOpen={onOpen} onTaskExecution={onTaskExecution} />
                    {onReveal && open && <CardFilesMenu id={c.id} onDocument={open} onReveal={onReveal} />}
                  </div>
                </td>
                <td className="text-ink-2">{STAGE_LABELS[c.stage]}</td>
                <td>
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <Avatar role={owner(c)} size={16} /> {ROLES[owner(c)].name}
                  </span>
                </td>
                <td className="pr-6">{c.needs_you ? <Pill tone="needs-po">{t("Needs you")}</Pill> : <span className="inline-block text-ink-2 first-letter:uppercase">{cardStatus(c)}</span>}{taskControls && isAssigned(c) && <StartImplementation id={c.id} controls={taskControls} status={bots[c.holder]?.status} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface BoardProps {
  focusedTask?: string;
  onTaskFocused?: () => void;
  onTaskExecution?: TaskLinksProps["onTaskExecution"];
  cards: BoardCard[];
  onOpen?: (id: string) => void;
  onReveal?: Reveal;
  bots?: Bots;
  layout?: "board" | "list";
  sprint?: DocRow;
  now?: number;
  /** Shown between the sprint summary and the columns: the PO's next step. */
  banner?: ReactNode;
  taskControls?: TaskControls;
}

export function BoardView({ cards, focusedTask, onTaskFocused, onTaskExecution, onOpen, onReveal, bots = {}, layout = "board", sprint, now, banner, taskControls }: BoardProps) {
  const reduced = useReducedMotion();
  const columns = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusedTask) return;
    const row = [...(board.current?.querySelectorAll<HTMLElement>("[data-task-row]") ?? [])]
      .find((item) => item.dataset.taskRow === focusedTask && item.getClientRects().length > 0);
    if (!row) return;
    const button = row.querySelector<HTMLButtonElement>("button[data-start-task]:not(:disabled)");
    const target = button ?? row;
    if (!button) row.tabIndex = -1;
    target.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest", inline: "nearest" });
    onTaskFocused?.();
  }, [focusedTask, layout, onTaskFocused]);
  // Slide a card to its new column when its stage changes.
  useFlip(columns, reduced, [cards.map((c) => `${c.id}:${c.stage}`).join("|")]);
  return (
    <div ref={board} className="flex min-w-0 flex-1 flex-col">
      <Summary cards={cards} bots={bots} sprint={sprint} now={now} />
      {taskControls?.block === "first_commit" && (
        <div id="team-board-git-block" role="status" className="mx-6 mb-3 flex shrink-0 items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs">
          <GitCommitHorizontal size={16} className="shrink-0 text-bad" aria-hidden />
          <p><strong className="text-ink">{t("First Git commit required")}</strong>{" "}
            <span className="text-ink-2">{t("Review and commit the initial files in Git to start.")}</span></p>
          {taskControls.checkout && <InitialCommit key={taskControls.checkout} checkout={taskControls.checkout}
            techLeadBusy={Boolean(bots.tech_lead && !["idle", "blocked"].includes(bots.tech_lead.status))} />}
        </div>
      )}
      {banner}
      {layout === "list" && <ListView onTaskExecution={onTaskExecution} cards={cards} onOpen={onOpen} onReveal={onReveal} bots={bots} taskControls={taskControls} />}
      <div ref={columns} data-tour="board" className={`studio-board-columns scroll-quiet min-h-0 flex-1 gap-2 overflow-x-auto px-6 pb-6 ${layout === "list" ? "hidden" : "flex"}`}>
        {STAGES.map((s) => (
          <Column key={s} onTaskExecution={onTaskExecution} stage={s} cards={cards.filter((c) => c.stage === s)} onOpen={onOpen} onReveal={onReveal} reduced={reduced} bots={bots} taskControls={taskControls} />
        ))}
      </div>
    </div>
  );
}
