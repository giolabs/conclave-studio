// What the PO can do next, from what Studio already knows: the documents that wait for the PO,
// the bots that wait for an answer, and the commands a bot suggested when its turn ended.
// Board and Handoff flow show these as buttons ("Next step · Team board" frames of the .pen).
import { useState } from "react";
import { ACCEPTABLE_FROM, type Api } from "./api";
import type { Bots } from "./bots";
import { ROLES } from "./format";
import { t } from "./i18n";
import type { Screen } from "../components/Sidebar";
import type { Activity, BoardCard, Role } from "./types";

/** A screen of the app: what a step or a notification opens. */
export type Target = { screen: Screen } | { document: string } | { bot: Role };

export type StepAction =
  | { kind: "open"; target: Target }
  /** Send the command to the bot that fits it; coding bots run it in a worktree named `label`. */
  | { kind: "run"; role: Role; command: string; label: string | null };

export interface NextStep {
  /** Stable while the step stands, so a dismissed step stays dismissed. */
  key: string;
  /** Who the step comes from: the document's author or the bot that asks. */
  from: Role;
  title: string;
  detail: string;
  action: StepAction;
  /** The same step as a command, for the PO who wants to copy it. */
  command: string | null;
  /** When the document was handed to the PO, if the board saw it. */
  at: number | null;
}

/** A command a bot suggested, with the comment it wrote next to it. */
export interface Suggested {
  command: string;
  note: string | null;
}

// A slash command at the start of a line (`/conclave:spec 12`, `/review --all`), not a path.
const SLASH = /^\s*[`$>]*\s*(\/[a-z][\w-]*(?::[\w-]+)?)(?=\s|`|$)([^#`\n]*)`?\s*(?:#\s*(.*))?$/;
// A conclave command at the start of a line.
const CONCLAVE = /^\s*[`$>]*\s*(conclave\s+[a-z][\w-]*[^#`\n]*)`?\s*(?:#\s*(.*))?$/;
const MAX_PER_BOT = 3;

/** The commands a bot's message suggests, in the order it wrote them. */
export function suggestedCommands(text: string): Suggested[] {
  const out: Suggested[] = [];
  for (const line of text.split("\n")) {
    const slash = SLASH.exec(line);
    const found = slash ? { command: `${slash[1]}${slash[2]}`.trim(), note: slash[3]?.trim() || null } : null;
    const cli = found ? null : CONCLAVE.exec(line);
    const hit = found ?? (cli ? { command: cli[1].trim(), note: cli[2]?.trim() || null } : null);
    if (hit && !out.some((s) => s.command === hit.command)) out.push(hit);
  }
  return out;
}

/** The kind of document a card is, from its id: ADR-0012 → "adr". */
function kindOf(id: string): string {
  return id.split("-")[0].toLowerCase();
}

/** A document or task that waits for the PO. */
function cardStep(card: BoardCard, activity: Activity[]): NextStep {
  const handed = activity.find((a) => a.handoff.artifact === card.id && a.handoff.to === "po");
  const base = { key: `card:${card.id}`, from: handed?.handoff.from ?? card.holder, detail: card.title, at: handed?.handoff.at_ms ?? null };
  if (card.status === null) return { ...base, title: t("Assign {0} to a bot", card.id), action: { kind: "open", target: { screen: "sprints" } }, command: null };
  if (card.grey_zones > 0) {
    const title = card.grey_zones === 1 ? t("Answer the grey zone in {0}", card.id) : t("Answer {0} grey zones in {1}", card.grey_zones, card.id);
    return { ...base, title, action: { kind: "open", target: { document: card.id } }, command: null };
  }
  const acceptable = ACCEPTABLE_FROM[kindOf(card.id)] === card.status;
  const title = kindOf(card.id) === "adr" ? t("Review {0} and accept it", card.id) : acceptable ? t("Review {0} and mark it ready", card.id) : t("Review {0}", card.id);
  return { ...base, title, action: { kind: "open", target: { document: card.id } }, command: acceptable ? `conclave accept ${card.id}` : null };
}

/** A bot that waits for an approval or answers. */
function answerStep(role: Role, approval: string | null): NextStep {
  return {
    key: `answer:${role}`,
    from: role,
    title: t("Answer the {0}", ROLES[role].name),
    detail: approval ? t("Asks to {0}", approval) : t("Asks you a question"),
    action: { kind: "open", target: { screen: "inbox" } },
    command: null,
    at: null,
  };
}

// Commands that write code, and commands that review it.
const CODE = /(?:[-:/]|\b)(?:dev|develop|implement|code|build|fix|refactor)\b/i;
const REVIEW = /\b(?:review|qa|verify)\b/i;
const TASK_ID = /\b([A-Z][A-Z0-9]*-\d+(?:-T\d+)?)\b/;

/** Which bot should run a suggested command: a coding bot for code, QA for reviews, else the bot that suggested it. */
export function botFor(command: string, from: Role, cards: BoardCard[]): { role: Role; label: string | null } {
  const label = TASK_ID.exec(command)?.[1] ?? null;
  if (CODE.test(command)) return { role: cards.find((c) => c.id === label)?.implementer ?? "backend", label };
  if (REVIEW.test(command)) return { role: "qa", label };
  return { role: from, label };
}

/** Bots that write code run only in a worktree of their own. */
export function isCoder(role: Role): boolean {
  return role === "backend" || role === "frontend" || role === "designer";
}

/** The bots that can run a suggested command; the PO is not one of them. */
export const RUNNERS: Role[] = ["pm", "tech_lead", "backend", "frontend", "designer", "qa"];

/** The commands a bot suggested when its turn ended. `conclave accept` stays the PO's click. */
function commandSteps(role: Role, text: string, cards: BoardCard[]): NextStep[] {
  return suggestedCommands(text)
    .filter((s) => !/^conclave\s+accept\b/.test(s.command))
    .slice(0, MAX_PER_BOT)
    .map((s) => ({
      key: `run:${role}:${s.command}`,
      from: role,
      title: t("Run {0}", s.command),
      detail: s.note ?? t("Suggested by the {0}", ROLES[role].name),
      action: { kind: "run", command: s.command, ...botFor(s.command, role, cards) },
      command: s.command,
      at: null,
    }));
}

/** Every next step, what waits for the PO first. `dismissed` holds the keys the PO closed. */
export function nextSteps(cards: BoardCard[], activity: Activity[], bots: Bots, dismissed: ReadonlySet<string> = new Set()): NextStep[] {
  const waiting = Object.entries(bots).flatMap(([role, b]) => (b && (b.approval || b.question) ? [answerStep(role as Role, b.approval?.action ?? null)] : []));
  const reviews = cards.filter((c) => c.needs_you).map((c) => cardStep(c, activity));
  const suggested = Object.entries(bots).flatMap(([role, b]) => (b && b.status === "idle" && b.lastText ? commandSteps(role as Role, b.lastText, cards) : []));
  return [...waiting, ...reviews, ...suggested].filter((s) => !dismissed.has(s.key));
}

/** The steps to show and what their buttons do. */
export function useNextSteps(cards: BoardCard[], activity: Activity[], bots: Bots, api: Pick<Api, "runBot" | "runInWorktree">, go: (target: Target) => void, onError: (e: string) => void) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const dismiss = (step: NextStep) => setDismissed((d) => new Set(d).add(step.key));
  /** Do the step; a run step can go to another bot than the one it suggests. */
  const act = (step: NextStep, runner?: Role) => {
    const a = step.action;
    if (a.kind === "open") return go(a.target);
    const role = runner ?? a.role;
    const started = isCoder(role) ? api.runInWorktree(role, a.label ?? "run", a.command) : api.runBot(role, a.command);
    started.then(() => {
      dismiss(step);
      go({ bot: role });
    }, (e: unknown) => onError(String(e)));
  };
  const copy = (command: string) => {
    navigator.clipboard.writeText(command).catch((e: unknown) => onError(t("Could not copy the command: {0}", String(e))));
  };
  return { steps: nextSteps(cards, activity, bots, dismissed), act, dismiss, copy };
}
