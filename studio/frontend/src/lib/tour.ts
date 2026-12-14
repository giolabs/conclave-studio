// The guided tour: fourteen stops on the real app, each one a screen to open, an element to ring
// and a short text. Elements mark themselves with `data-tour="<target>"`. What the PO has seen
// is kept in localStorage, so the welcome shows once and Help can tick the chapters done.
import type { Screen } from "../components/Sidebar";
import { report } from "./errors";
import { t } from "./i18n";
import type { Role } from "./types";

/** Where a stop takes the PO: a screen, the first document on the board, or a bot's detail. */
export type TourPlace = { screen: Screen } | { document: true } | { bot: Role };

export interface TourStop {
  place: TourPlace;
  /** The `data-tour` value of the element to ring. */
  target: string;
  title: string;
  body: string;
}

export const STOPS: TourStop[] = [
  { place: { screen: "board" }, target: "nav", title: t("Your repos and screens"), body: t("The sidebar holds the open repository, every screen and your team. The number next to Decision inbox is what waits for you.") },
  { place: { screen: "board" }, target: "new-idea", title: t("Start with an idea"), body: t("New idea goes to the PM bot. Describe the problem in plain words: it becomes an IDEA document, then the Tech Lead drafts the ADR.") },
  { place: { screen: "board" }, target: "board", title: t("Follow the work"), body: t("Cards move Idea → ADR → Spec → Tasks → Code → Review → Done. The avatar is who holds the card; a pulsing card waits for you.") },
  { place: { screen: "inbox" }, target: "inbox-list", title: t("Decisions wait for you here"), body: t("ADRs and specs ready to accept, questions a bot asked, tool approvals and tasks to assign. Nothing is accepted until you click Accept and confirm.") },
  { place: { document: true }, target: "document", title: t("Read before you accept"), body: t("Rendered or source, diff against an earlier version, and the grey zones left. Ask the author chats with the bot that wrote it and changes nothing.") },
  { place: { screen: "flow" }, target: "flow-map", title: t("Watch the team work live"), body: t("Each card is a bot: what it does now and how full its context is. Packets on the routes are artifacts changing hands; the timeline and live feed show who worked when.") },
  { place: { bot: "pm" }, target: "bot", title: t("One bot up close"), body: t("Its current task, history and handoffs. Pause, resume or stop it, assign a task, or continue a run that was cut off.") },
  { place: { screen: "board" }, target: "activity", title: t("What just happened"), body: t("Every bot message and handoff, folded. The box at the bottom sends a message to the PM bot.") },
  { place: { screen: "documents" }, target: "documents", title: t("Your library"), body: t("Every idea, ADR, spec and sprint in the repository, with status and grey zones. Sprints has its own screen with the progress of each sprint.") },
  { place: { screen: "board" }, target: "search", title: t("Find anything"), body: t("⌘K searches ADRs, specs, ideas and notes from any screen.") },
  { place: { screen: "team" }, target: "team", title: t("Shape your team"), body: t("Pick Claude Code or Codex for each bot, the tools it may use without asking and its instructions. Each bot is a file in .conclave/team/, versioned with the repo.") },
  { place: { screen: "models" }, target: "models", title: t("Spend where it matters"), body: t("Templates (Max quality, Balanced, Economy), a model and effort per bot, and a usage guard that eases support bots near your plan limit.") },
  { place: { screen: "requirements" }, target: "requirements", title: t("Keep the Mac ready"), body: t("Checks the CLIs and the project, installs or repairs what is missing after showing the exact command, and opens the logs.") },
  { place: { screen: "board" }, target: "sidebar-footer", title: t("Make it yours"), body: t("Switch English or Spanish and light or dark here. Help replays this tour, jumps to a stop and opens the developer guide.") },
];

/** Stops grouped as Help lists them: a name and the first and last stop, counted from 0. */
export const CHAPTERS: { name: string; first: number; last: number }[] = [
  { name: t("Your first idea"), first: 0, last: 2 },
  { name: t("Decide and review"), first: 3, last: 4 },
  { name: t("Watch the team"), first: 5, last: 7 },
  { name: t("Find anything"), first: 8, last: 9 },
  { name: t("Team and models"), first: 10, last: 11 },
  { name: t("Setup and help"), first: 12, last: 13 },
];

const KEY = "conclave-studio-tour";

interface Progress {
  /** The welcome was shown, whatever the PO chose. */
  offered: boolean;
  /** Stops seen, counted from 0. */
  seen: number[];
}

export function readProgress(): Progress {
  const empty: Progress = { offered: false, seen: [] };
  const raw = localStorage.getItem(KEY);
  if (!raw) return empty;
  try {
    const kept = JSON.parse(raw) as Partial<Progress>;
    return { offered: kept.offered === true, seen: Array.isArray(kept.seen) ? kept.seen.filter((n) => typeof n === "number") : [] };
  } catch (e) {
    report(`could not read the tour progress, starting over: ${String(e)}`);
    return empty;
  }
}

export function writeProgress(progress: Progress): void {
  localStorage.setItem(KEY, JSON.stringify(progress));
}

/** Whether every stop of a chapter was seen. */
export function chapterDone(seen: number[], chapter: { first: number; last: number }): boolean {
  for (let i = chapter.first; i <= chapter.last; i++) if (!seen.includes(i)) return false;
  return true;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Side = "bottom" | "top" | "right" | "left" | "inside";

const GAP = 12;

/**
 * Where the coachmark goes next to the ringed element: below, above, right or left, whichever
 * fits first in the window; inside its lower right corner when the element fills the window.
 */
export function placeCard(target: Rect | null, card: { width: number; height: number }, view: { width: number; height: number }): { x: number; y: number; side: Side } {
  const clampX = (x: number) => Math.min(Math.max(GAP, x), view.width - card.width - GAP);
  const clampY = (y: number) => Math.min(Math.max(GAP, y), view.height - card.height - GAP);
  if (!target) return { x: (view.width - card.width) / 2, y: (view.height - card.height) / 2, side: "inside" };
  const below = target.y + target.height + GAP;
  if (below + card.height <= view.height - GAP) return { x: clampX(target.x + target.width - card.width), y: below, side: "bottom" };
  const above = target.y - GAP - card.height;
  if (above >= GAP) return { x: clampX(target.x + target.width - card.width), y: above, side: "top" };
  const right = target.x + target.width + GAP;
  if (right + card.width <= view.width - GAP) return { x: right, y: clampY(target.y), side: "right" };
  const left = target.x - GAP - card.width;
  if (left >= GAP) return { x: left, y: clampY(target.y), side: "left" };
  return { x: clampX(target.x + target.width - card.width - 2 * GAP), y: clampY(target.y + target.height - card.height - 2 * GAP), side: "inside" };
}

const TOUR_EVENT = "conclave:tour";
const GUIDE_EVENT = "conclave:guide";

/** Starts the tour at a stop, counted from 0, from anywhere in the app. */
export function startTour(stop = 0): void {
  window.dispatchEvent(new CustomEvent<number>(TOUR_EVENT, { detail: stop }));
}

/** Opens the developer guide, at a section anchor when one is given. */
export function openGuide(section?: string): void {
  window.dispatchEvent(new CustomEvent<string | undefined>(GUIDE_EVENT, { detail: section }));
}

export function onStartTour(handle: (stop: number) => void): () => void {
  const listen = (e: Event) => handle((e as CustomEvent<number>).detail);
  window.addEventListener(TOUR_EVENT, listen);
  return () => window.removeEventListener(TOUR_EVENT, listen);
}

export function onOpenGuide(handle: (section: string | undefined) => void): () => void {
  const listen = (e: Event) => handle((e as CustomEvent<string | undefined>).detail);
  window.addEventListener(GUIDE_EVENT, listen);
  return () => window.removeEventListener(GUIDE_EVENT, listen);
}
