import type { BotLive } from "./bots";
import type { HistoryEntry } from "./history";
import type { Role } from "./types";

export interface PermissionRequest {
  role: Role;
  id: string;
  sessionId?: string | null;
}

export interface ExecutionFocus {
  role: Role;
  sessionId?: string | null;
  startedAt?: number;
  notBefore?: number;
  artifact?: string;
}

export function pendingPermission(role: Role, live?: BotLive): PermissionRequest | undefined {
  return live?.approval ? { role, id: live.approval.requestId, sessionId: live.sessionId } : undefined;
}

export function permissionMatches(request: PermissionRequest, live?: BotLive): boolean {
  return live?.approval?.requestId === request.id && (!request.sessionId || live.sessionId === request.sessionId);
}

function lastIndex(entries: HistoryEntry[], predicate: (entry: HistoryEntry) => boolean): number {
  for (let index = entries.length - 1; index >= 0; index--) {
    if (predicate(entries[index])) return index;
  }
  return -1;
}

export function executionFor(request: PermissionRequest, history: HistoryEntry[], artifact?: string): ExecutionFocus {
  const entries = history.filter(({ bot }) => bot === request.role);
  const start = lastIndex(entries, ({ event }) => event?.type === "session_started" &&
    (!request.sessionId || event.session_id === request.sessionId));
  const earlier = entries.slice(0, Math.max(0, start));
  const previous = lastIndex(earlier, ({ event }) => event?.type === "session_started" || event?.type === "turn_completed");
  const context = earlier.slice(previous + 1);
  const asked = context[lastIndex(context, ({ asked }) => Boolean(asked))];
  return { role: request.role, sessionId: request.sessionId, startedAt: entries[start]?.at_ms,
    artifact: asked?.asked?.about ?? artifact };
}

export function executionHistory(history: HistoryEntry[], focus: ExecutionFocus): HistoryEntry[] {
  const entries = history.filter(({ bot }) => bot === focus.role);
  const matches = ({ event, at_ms }: HistoryEntry) => at_ms >= (focus.notBefore ?? 0) && event?.type === "session_started" &&
    (!focus.sessionId || event.session_id === focus.sessionId);
  const start = entries.findIndex((entry) => matches(entry) && entry.at_ms === focus.startedAt);
  const beginning = start < 0 ? lastIndex(entries, matches) : start;
  if (beginning < 0) return [];
  const end = entries.findIndex(({ event }, i) => i > beginning && (event?.type === "session_started" || event?.type === "turn_completed"));
  return entries.slice(beginning, end < 0 ? undefined : end + (entries[end].event?.type === "turn_completed" ? 1 : 0));
}
