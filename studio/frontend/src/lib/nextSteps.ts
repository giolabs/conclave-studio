// What the PO can do next, from what Studio already knows: the documents that wait for the PO,
// the bots that wait for an answer, and the next actions the bots proposed. The Studio core
// routes each action to a bot (ADR-0005); this file only shows the route and asks for the PO's
// pick when the core can't decide. Board and Handoff flow show these as buttons
// ("Next step · Team board" frames of the .pen).
import { useEffect, useMemo, useState } from "react";
import { ACCEPTABLE_FROM, type Api } from "./api";
import type { BotLive, Bots } from "./bots";
import { pendingPermission, taskReference, type PermissionRequest } from "./permissions";
import { ROLES } from "./format";
import { t } from "./i18n";
import type { Screen } from "../components/Sidebar";
import type { ActionKind, Activity, BoardCard, NextAction, Planned, Proposal, Role, Route } from "./types";

/** A screen of the app: what a step or a notification opens. */
export type Target = { screen: Screen; decisionId?: string; boardTask?: string } | { document: string } | { bot: Role } | { permission: PermissionRequest };

export type StepAction =
  | { kind: "open"; target: Target }
  /** Run a routed next action: with its bot, or the one the PO picks when the route is a choice. */
  | { kind: "dispatch"; planned: Planned };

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

/** A document that waits for the PO. */
function cardStep(card: BoardCard, activity: Activity[]): NextStep {
  const handed = activity.find((a) => a.handoff.artifact === card.id && a.handoff.to === "po");
  const base = { key: `card:${card.id}`, from: handed?.handoff.from ?? card.holder, detail: card.title, at: handed?.handoff.at_ms ?? null };
  if (card.grey_zones > 0) {
    const title = card.grey_zones === 1 ? t("Answer the grey zone in {0}", card.id) : t("Answer {0} grey zones in {1}", card.grey_zones, card.id);
    return { ...base, title, action: { kind: "open", target: { document: card.id } }, command: null };
  }
  const acceptable = ACCEPTABLE_FROM[kindOf(card.id)] === card.status;
  const title = kindOf(card.id) === "adr" ? t("Review {0} and accept it", card.id) : acceptable ? t("Review {0} and mark it ready", card.id) : t("Review {0}", card.id);
  return { ...base, title, action: { kind: "open", target: { document: card.id } }, command: acceptable ? `conclave accept ${card.id}` : null };
}

/** A bot that waits for an approval or answers. */
function answerStep(role: Role, bot: BotLive): NextStep {
  const permission = pendingPermission(role, bot);
  return {
    key: permission ? `approval:${role}:${permission.sessionId ?? ""}:${permission.id}` : `answer:${role}`,
    from: role,
    title: t("Answer the {0}", ROLES[role].name),
    detail: bot.approval ? t("Asks to {0}", bot.approval.action) : t("Asks you a question"),
    action: { kind: "open", target: permission ? { permission } : { screen: "inbox" } },
    command: null,
    at: null,
  };
}

/** The bots that can run a next action; the PO is not one of them. */
export const RUNNERS: Role[] = ["pm", "tech_lead", "backend", "frontend", "designer", "qa"];

/** What the bots proposed when their last turn ended: the typed steps of the `next` tool, or
 *  the commands in their reply. `conclave accept` stays the PO's click on the document. */
export function proposals(bots: Bots): Proposal[] {
  return Object.entries(bots).flatMap(([role, b]): Proposal[] => {
    if (!b || b.status !== "idle") return [];
    const from = role as Role;
    if (b.next?.length) return b.next.slice(0, MAX_PER_BOT).map((action) => ({ from, action }));
    if (!b.lastText) return [];
    return suggestedCommands(b.lastText)
      .filter((s) => !/^conclave\s+accept\b/.test(s.command))
      .slice(0, MAX_PER_BOT)
      .map((s) => ({ from, command: s.command }));
  });
}

const KIND_TITLES: Partial<Record<ActionKind, string>> = {
  capture_idea: "Write the idea",
  plan_sprint: "Plan the sprint",
  close_sprint: "Close the sprint",
  write_adr: "Write an ADR",
  revise_adr: "Revise {0}",
  write_spec: "Write the spec for {0}",
  split_tasks: "Split {0} into tasks",
  implement: "Implement {0}",
  design: "Design {0}",
  review: "Review {0}",
  verify: "Verify {0}",
};

function actionTitle(a: NextAction): string {
  if (a.command) return t("Run {0}", a.command);
  const title = KIND_TITLES[a.kind];
  return title ? t(title, a.artifact ?? "").trim() : t("Next step");
}

/** Why the core picked the bot, in the PO's words. */
export function routeReason(route: Route, action: NextAction): string {
  const r = route.runner;
  const bot = r.type === "bot" ? ROLES[r.role].name : "";
  switch (route.rule) {
    case "po_only":
      return t("Only you can do this");
    case "state_machine":
      return t("The {0} holds {1}", bot, action.artifact ?? "");
    case "implementer":
      return t("The {0} implements {1}", bot, action.artifact ?? "");
    case "area":
      return r.type === "bot" ? t("The {0} handles {1}", bot, action.area ?? t("this area")) : t("More than one bot handles {0}: pick one", action.area ?? "");
    case "owns":
      return r.type === "bot" ? t("The {0} owns these files", bot) : t("More than one bot owns these files: pick one");
    case "capability":
      return t("Only the {0} does this", bot);
    case "saved":
      return t("You chose the {0} for this", bot);
    case "po_picks":
      return action.kind === "unknown" ? t("Studio doesn't know this command: pick the bot") : t("More than one bot can do it: pick one");
  }
}

/** A routed action as a step. The PO's own actions open the document or the inbox. */
function plannedStep(p: Planned): NextStep {
  const a = p.action;
  const r = p.route.runner;
  const base = { key: `do:${a.from ?? "board"}:${a.kind}:${a.artifact ?? ""}:${a.command ?? ""}`, from: a.from ?? "po", title: actionTitle(a), command: a.command, at: null };
  const detail = [a.why, routeReason(p.route, a)].filter(Boolean).join(" · ");
  if ((a.kind === "implement" || a.kind === "design") && a.artifact?.includes(" · T")) {
    return { ...base, command: null, title: t("Confirm assignment for {0}", a.artifact), detail,
      action: { kind: "open", target: { screen: "inbox", decisionId: a.artifact } } };
  }
  if (r.type === "po") return { ...base, detail, action: { kind: "open", target: r.document ? { document: r.document } : { screen: "inbox" } } };
  return { ...base, detail, action: { kind: "dispatch", planned: p } };
}

/** Every next step, what waits for the PO first. `dismissed` holds the keys the PO closed. */
export function nextSteps(cards: BoardCard[], activity: Activity[], bots: Bots, planned: Planned[], dismissed: ReadonlySet<string> = new Set()): NextStep[] {
  const waiting = Object.entries(bots).flatMap(([role, b]) => (b && (b.approval || b.question) ? [answerStep(role as Role, b)] : []));
  // Tasks are next actions of their own, routed by the core.
  const reviews = cards.filter((c) => c.needs_you && c.status !== null).map((c) => cardStep(c, activity));
  const routed = planned.filter(({ action }) => !action.artifact?.includes(" · T") ||
    !["implement", "design"].includes(action.kind) ||
    cards.some((card) => card.id === action.artifact && card.stage === "tasks" && card.holder === "po")).map(plannedStep);
  const taskReviews = cards.flatMap((card): NextStep[] => card.stage === "review" && card.needs_you && taskReference(card.id) ? [{
    key: `review:${card.id}`, from: card.implementer ?? card.holder, title: t("Review {0}", card.id),
    detail: t("This task is waiting for your review."),
    action: { kind: "open", target: { screen: "inbox", decisionId: card.id } }, command: null, at: null,
  }] : []);
  const assigned = cards.flatMap((card): NextStep[] => card.stage === "tasks" && card.implementer ? [{
    key: `start:${card.id}`, from: card.implementer, title: t("Start implementation for {0}", card.id),
    detail: t("{0} is assigned. You choose when to start.", ROLES[card.implementer].name),
    action: { kind: "open", target: { screen: "board", boardTask: card.id } }, command: null, at: null,
  }] : []);
  const seen = new Set<string>();
  return [...waiting, ...taskReviews, ...assigned, ...reviews, ...routed].filter((s) => !dismissed.has(s.key) && !seen.has(s.key) && Boolean(seen.add(s.key)));
}

/** The routes for what the bots proposed and the tasks that wait, asked again when either changes.
 *  Nothing is asked before a repository is open: the window renders before the app reopens it. */
function usePlanned(repo: string | undefined, cards: BoardCard[], bots: Bots, api: Pick<Api, "nextActions">, onError: (e: string) => void): Planned[] {
  const [planned, setPlanned] = useState<Planned[]>([]);
  const asked = useMemo(() => proposals(bots), [bots]);
  const key = JSON.stringify([repo, asked, cards.filter((c) => c.stage === "tasks").map((c) => [c.id, c.holder, c.area])]);
  useEffect(() => {
    if (!repo) return setPlanned([]);
    let live = true;
    api.nextActions(asked).then(
      (p) => live && setPlanned(p),
      (e: unknown) => live && onError(t("Could not plan the next steps: {0}", String(e))),
    );
    return () => {
      live = false;
    };
    // `key` stands for `repo`, `asked` and the task cards; the callbacks are not inputs.
  }, [key]);
  return planned;
}

/** The steps to show and what their buttons do. */
export function useNextSteps(repo: string | undefined, cards: BoardCard[], activity: Activity[], bots: Bots, api: Pick<Api, "nextActions" | "dispatchAction">, go: (target: Target) => void, onError: (e: string) => void) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const planned = usePlanned(repo, cards, bots, api, onError);
  const dismiss = (step: NextStep) => setDismissed((d) => new Set(d).add(step.key));
  /** Do the step. A route that is a choice needs the PO's pick; without one it opens the board. */
  const act = (step: NextStep, runner?: Role, remember = false) => {
    const a = step.action;
    if (a.kind === "open") return go(a.target);
    if (a.planned.route.runner.type === "choose" && !runner) return go({ screen: "board" });
    api.dispatchAction(a.planned.action, runner ?? null, remember).then(
      (role) => {
        dismiss(step);
        go({ bot: role });
      },
      (e: unknown) => onError(String(e)),
    );
  };
  const copy = (command: string) => {
    navigator.clipboard.writeText(command).catch((e: unknown) => onError(t("Could not copy the command: {0}", String(e))));
  };
  return { steps: nextSteps(cards, activity, bots, planned, dismissed), act, dismiss, copy };
}
