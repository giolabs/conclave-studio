import { invoke, listen } from "./desktop";
// Every bot's conversation, as the app keeps it in `.conclave/studio/history/`: what each turn
// said and did, for the live feed and Bot detail. New events join it as they arrive.
import { useEffect, useState } from "react";
import * as backend from "./backend";
import { type BotEvent, BOT_EVENT_VERSION, type Envelope, describe, permissionLabel } from "./bots";
import { t } from "./i18n";
import type { Role } from "./types";

/** What the PO asked a bot, in the PO's words, and the document it was about. */
export interface Asked {
  text: string;
  about?: string | null;
}

/** One thing a bot said or did, or what the PO asked it. */
export interface HistoryEntry {
  at_ms: number;
  v: number;
  bot: Role;
  event?: BotEvent | null;
  asked?: Asked | null;
}

/** The events the app keeps in a conversation; the rest (deltas, usage) only feed live state. */
export function keeps(e: BotEvent): boolean {
  return ["session_started", "text", "action_started", "approval_requested", "request_resolved", "question_asked", "permission_denied", "turn_completed", "warning"].includes(e.type);
}

/** One line for an entry that is not a message, or null for a message (shown as text). */
export function summary(e: BotEvent): string | null {
  switch (e.type) {
    case "session_started":
      return t("started a run");
    case "action_started":
      return describe(e.action);
    case "approval_requested":
      return t("asks to {0}", permissionLabel(e.action));
    case "request_resolved":
      return t("Request answered");
    case "question_asked":
      return t("asks you a question");
    case "permission_denied":
      return t("{0} was refused: {1}", e.tool, e.detail);
    case "turn_completed":
      return e.ok ? t("finished its turn") : t("stopped: {0}", e.summary);
    case "warning":
      return e.message;
    default:
      return null;
  }
}

/** Whether the entry waits for the PO: a question or an approval. */
export function asksYou(e: BotEvent | null | undefined): boolean {
  return e?.type === "question_asked" || e?.type === "approval_requested";
}

/** One exchange with a bot: what the PO asked and what the bot said until its turn ended. */
export interface Exchange {
  asked: HistoryEntry;
  replies: HistoryEntry[];
}

/** The last `limit` exchanges with `bot`, oldest first; with `about`, only those about that document. */
export function exchanges(history: HistoryEntry[], bot: Role, about: string | null, limit: number): Exchange[] {
  const out: Exchange[] = [];
  let open: Exchange | null = null;
  for (const e of history) {
    if (e.bot !== bot) continue;
    if (e.asked) {
      open = (about === null || e.asked.about === about) ? { asked: e, replies: [] } : null;
      if (open) out.push(open);
    } else if (open && e.event) {
      open.replies.push(e);
    }
  }
  return out.slice(-limit);
}

async function read(): Promise<HistoryEntry[]> {
  return invoke<HistoryEntry[]>("bot_history");
}

/** The open repository's conversations, oldest first, growing as the bots work. */
export function useHistory(path: string | undefined, sample: HistoryEntry[] = []): HistoryEntry[] {
  const [entries, setEntries] = useState<HistoryEntry[]>(backend.inDesktop() ? [] : sample);
  useEffect(() => {
    if (!backend.inDesktop() || !path) return;
    setEntries([]);
    let stop: (() => void) | undefined;
    let closed = false;
    const add = (env: Envelope) => {
      if (env.v > BOT_EVENT_VERSION || !keeps(env.event)) return;
      setEntries((all) => [...all, { at_ms: Date.now(), v: env.v, bot: env.bot as Role, event: env.event }]);
    };
    (async () => {
      const events = await backend.onBotEvent(add);
      const asks = await listen<HistoryEntry>("bot-asked", (e) => setEntries((all) => [...all, e.payload]));
      const listening = () => {
        events();
        asks();
      };
      if (closed) return listening();
      stop = listening;
      const kept = await read();
      setEntries((arrived) => [...kept, ...arrived]);
    })().catch((e: unknown) => backend.logError(`could not read the bots' history: ${String(e)}`));
    return () => {
      closed = true;
      stop?.();
    };
  }, [path]);
  return entries;
}
