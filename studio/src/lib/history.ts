// Every bot's conversation, as the app keeps it in `.conclave/studio/history/`: what each turn
// said and did, for the live feed and Bot detail. New events join it as they arrive.
import { useEffect, useState } from "react";
import * as backend from "./backend";
import { type BotEvent, BOT_EVENT_VERSION, type Envelope, describe } from "./bots";
import { t } from "./i18n";
import type { Role } from "./types";

export interface HistoryEntry {
  at_ms: number;
  v: number;
  bot: Role;
  event: BotEvent;
}

/** The events the app keeps in a conversation; the rest (deltas, usage) only feed live state. */
export function keeps(e: BotEvent): boolean {
  return ["session_started", "text", "action_started", "approval_requested", "question_asked", "permission_denied", "turn_completed", "warning"].includes(e.type);
}

/** One line for an entry that is not a message, or null for a message (shown as text). */
export function summary(e: BotEvent): string | null {
  switch (e.type) {
    case "session_started":
      return t("started a run");
    case "action_started":
      return describe(e.action);
    case "approval_requested":
      return t("asks to {0}", describe(e.action));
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
export function asksYou(e: BotEvent): boolean {
  return e.type === "question_asked" || e.type === "approval_requested";
}

async function read(): Promise<HistoryEntry[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<HistoryEntry[]>("bot_history");
}

/** The open repository's conversations, oldest first, growing as the bots work. */
export function useHistory(path: string | undefined, sample: HistoryEntry[] = []): HistoryEntry[] {
  const [entries, setEntries] = useState<HistoryEntry[]>(backend.inTauri() ? [] : sample);
  useEffect(() => {
    if (!backend.inTauri() || !path) return;
    setEntries([]);
    let stop: (() => void) | undefined;
    let closed = false;
    const add = (env: Envelope) => {
      if (env.v > BOT_EVENT_VERSION || !keeps(env.event)) return;
      setEntries((all) => [...all, { at_ms: Date.now(), v: env.v, bot: env.bot as Role, event: env.event }]);
    };
    (async () => {
      const listening = await backend.onBotEvent(add);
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
