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
  awaitingHistory?: boolean;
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
  if (focus.awaitingHistory && focus.artifact) {
    const recorded = taskExecution(history, focus.artifact, focus.role);
    return recorded.awaitingHistory ? [] : executionHistory(history, recorded);
  }
  const entries = history.filter(({ bot }) => bot === focus.role);
  const matches = ({ event, at_ms }: HistoryEntry) => at_ms >= (focus.notBefore ?? 0) && event?.type === "session_started" &&
    (!focus.sessionId || event.session_id === focus.sessionId);
  const start = entries.findIndex((entry) => matches(entry) && entry.at_ms === focus.startedAt);
  const beginning = focus.startedAt === undefined ? lastIndex(entries, matches) : start;
  if (beginning < 0) return [];
  const end = entries.findIndex(({ event }, i) => i > beginning && (event?.type === "session_started" || event?.type === "turn_completed"));
  return entries.slice(beginning, end < 0 ? undefined : end + (entries[end].event?.type === "turn_completed" ? 1 : 0));
}

/** Find the turn containing this request, including when a session was resumed. */
export function permissionRecord(request: PermissionRequest, history: HistoryEntry[]) {
  const entries = history.filter(({ bot }) => bot === request.role);
  let turn: HistoryEntry | undefined;
  let recorded: { execution: ExecutionFocus; answered: boolean } | undefined;
  let about: string | undefined;
  let turnArtifact: string | undefined;
  for (const entry of entries) {
    if (entry.asked) about = entry.asked.about ?? undefined;
    const event = entry.event;
    if (event?.type === "session_started") {
      turn = entry;
      turnArtifact = about;
      about = undefined;
    }
    if (event?.type === "approval_requested" && event.request_id === request.id &&
        (!request.sessionId || (turn?.event?.type === "session_started" && turn.event.session_id === request.sessionId))) {
      recorded = {
        execution: { role: request.role, sessionId: request.sessionId, startedAt: turn?.at_ms, artifact: turnArtifact },
        answered: false,
      };
    }
    if (event?.type === "request_resolved" && event.request_id === request.id &&
        recorded && recorded.execution.startedAt === turn?.at_ms) recorded.answered = true;
    if (event?.type === "turn_completed") {
      turn = undefined;
      turnArtifact = undefined;
      about = undefined;
    }
  }
  return recorded;
}

/** An artifact links to its recorded run, even if the bot moved on to another task. */
export function taskExecution(history: HistoryEntry[], artifact: string, role: Role): ExecutionFocus {
  let asked = false;
  let execution: ExecutionFocus = { role, artifact, awaitingHistory: true };
  for (const entry of history) {
    if (entry.bot !== role) continue;
    if (entry.asked) asked = entry.asked.about === artifact;
    if (entry.event?.type === "session_started") {
      if (asked) execution = { role, artifact, sessionId: entry.event.session_id, startedAt: entry.at_ms };
      asked = false;
    }
    if (entry.event?.type === "turn_completed") asked = false;
  }
  return execution;
}

export function taskReference(id: string): { spec: string; task: number } | undefined {
  const match = /^(.+) · T([0-9]+)$/.exec(id);
  return match ? { spec: match[1], task: Number(match[2]) } : undefined;
}
