import { describe, permissionLabel, type Bots } from "../../lib/bots";
import { invoke, inDesktop } from "../../lib/desktop";
import { activityVerb } from "../../lib/format";
import { summary, type HistoryEntry } from "../../lib/history";
import { t } from "../../lib/i18n";
import type { Activity, Role } from "../../lib/types";

export interface ActivityDocument {
  id: string | null;
  title: string;
  path: string;
  status: string | null;
  at_ms: number;
  reviewed_at?: number;
}

export function activityDocuments(): Promise<ActivityDocument[]> {
  return inDesktop() ? invoke("activity_documents") : Promise.resolve([]);
}

type Base = { key: string; at: number; role?: Role; label: string; artifact?: string };
export type Decision = { kind: "artifact"; id: string } | { kind: "agent"; role: Role; request: string; requestKind: "approval" | "question"; sessionId?: string | null };
export type Entry =
  | (Base & { type: "message" | "handoff" | "result"; text: string })
  | (Base & { type: "operation"; actions: string[]; until: number })
  | (Base & { type: "document"; doc: ActivityDocument })
  | (Base & { type: "decision"; text: string; decision?: Decision });

export function timeline(
  history: HistoryEntry[], activity: Activity[], docs: ActivityDocument[],
  bots: Bots, checkout: string,
): Entry[] {
  const editors = new Map<string, { role: Role; at: number }>();
  const rows: Entry[] = [];
  const historyRequests = new Set<string>();
  const contexts = new Map<Role, string>();
  const sessions = new Map<Role, string>();

  history.forEach(({ asked, event, bot, at_ms: at }, index) => {
    if (event?.type === "session_started") sessions.set(bot, event.session_id);
    const base = { key: `history-${index}-${at}`, at, role: bot, artifact: contexts.get(bot) };
    if (asked) {
      if (asked.about) contexts.set(bot, asked.about);
      else contexts.delete(bot);
      rows.push({ ...base, artifact: asked.about ?? undefined, role: "po", type: "message", label: t("Message to the team"), text: asked.text });
    } else if (event?.type === "text" && event.text.trim()) {
      rows.push({ ...base, type: "message", label: t("Message to the team"), text: event.text });
    } else if (event?.type === "action_started") {
      if (event.action.kind === "edit_file") {
        for (const path of event.action.path.split(", ")) {
          editors.set(path.startsWith(checkout + "/") ? path.slice(checkout.length + 1) : path.replace(/^\.\//, ""), { role: bot, at });
        }
      }
      rows.push({ ...base, type: "operation", label: t("Grouped operations"), actions: [describe(event.action)], until: at });
    } else if (event?.type === "question_asked" || event?.type === "approval_requested") {
      const live = bots[bot];
      const request = event.request_id;
      const sessionId = sessions.get(bot);
      const current = !live?.sessionId || sessionId === live.sessionId;
      if (current) historyRequests.add(`${bot}:${request}`);
      const requestKind = event.type === "approval_requested" ? "approval" : "question";
      const pending = current && live?.[requestKind]?.requestId === request;
      rows.push({
        ...base, type: "decision", label: t("Asked for your input"),
        text: event.type === "question_asked" ? event.questions.map(({ question }) => question).join("\n") : permissionLabel(event.action),
        decision: pending ? { kind: "agent", role: bot, request, requestKind, sessionId } : undefined,
      });
    } else if (event?.type === "turn_completed") {
      contexts.delete(bot);
      rows.push({ ...base, type: "result", label: event.ok ? t("Run completed") : t("Run stopped"), text: event.summary });
    } else if (event) {
      const text = summary(event);
      if (text) rows.push({ ...base, type: "message", label: t("Agent activity"), text });
    }
  });

  for (const role of Object.keys(bots) as Role[]) {
    const live = bots[role];
    const pending = live?.question ?? live?.approval;
    if (!pending || historyRequests.has(`${role}:${pending.requestId}`)) continue;
    rows.push({
      key: `live-request-${role}-${pending.requestId}`, at: 0, role, type: "decision", label: t("Waiting for your decision"),
      text: live?.question?.questions.map(({ question }) => question).join("\n") ?? live?.approval?.action ?? "",
      decision: { kind: "agent", role, request: pending.requestId, requestKind: live?.question ? "question" : "approval", sessionId: live?.sessionId },
    });
  }

  docs.forEach((doc) => {
    const editor = editors.get(doc.path);
    // Only attribute a file when its modification followed a recorded edit, with room for clock precision.
    const role = editor && doc.at_ms >= editor.at - 1000 && doc.at_ms - editor.at <= 120_000 ? editor.role : undefined;
    rows.push({ key: `doc-${doc.path}`, type: "document", doc, at: doc.at_ms, role, label: t("Document updated") });
  });
  activity.forEach((item, index) => rows.push({
    key: `handoff-${index}-${item.handoff.at_ms}`, type: "handoff", role: item.handoff.from, at: item.handoff.at_ms,
    label: activityVerb(item), text: item.title,
  }));

  return rows.sort((a, b) => (a.at || Infinity) - (b.at || Infinity));
}

export function groupOperations(rows: Entry[]): Entry[] {
  const grouped: Entry[] = [];
  for (const row of rows) {
    const previous = grouped.at(-1);
    if (previous?.type === "operation" && row.type === "operation" && previous.role === row.role && previous.artifact === row.artifact && row.at - previous.until < 300_000) {
      previous.actions.push(...row.actions);
      previous.until = row.at;
    } else {
      grouped.push(row.type === "operation" ? { ...row, actions: [...row.actions] } : row);
    }
  }
  return grouped;
}
