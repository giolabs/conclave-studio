import { describe, type Bots } from "../../lib/bots";
import { invoke, inDesktop } from "../../lib/desktop";
import { activityVerb } from "../../lib/format";
import { summary, type HistoryEntry } from "../../lib/history";
import { t } from "../../lib/i18n";
import type { Activity, InboxItem, Role } from "../../lib/types";

export interface ActivityDocument {
  id: string | null;
  title: string;
  path: string;
  status: string | null;
  at_ms: number;
}

export function activityDocuments(): Promise<ActivityDocument[]> {
  return inDesktop() ? invoke("activity_documents") : Promise.resolve([]);
}

type Base = { key: string; at: number; role?: Role; label: string };
export type Decision = { kind: "artifact"; id: string } | { kind: "agent"; role: Role; request: string };
export type Entry =
  | (Base & { type: "message" | "handoff"; text: string })
  | (Base & { type: "operation"; actions: string[]; until: number })
  | (Base & { type: "document"; doc: ActivityDocument })
  | (Base & { type: "decision"; text: string; decision?: Decision });

export function timeline(
  history: HistoryEntry[], activity: Activity[], docs: ActivityDocument[],
  inbox: InboxItem[], bots: Bots, checkout: string,
): Entry[] {
  const editors = new Map<string, { role: Role; at: number }>();
  const rows: Entry[] = [];
  const historyRequests = new Set<string>();

  history.forEach(({ asked, event, bot, at_ms: at }, index) => {
    const base = { key: `history-${index}-${at}`, at, role: bot };
    if (asked) {
      rows.push({ ...base, role: "po", type: "message", label: t("Message to the team"), text: asked.text });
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
      historyRequests.add(`${bot}:${request}`);
      const pending = live?.question?.requestId === request || live?.approval?.requestId === request;
      rows.push({
        ...base, type: "decision", label: t("Asked for your input"),
        text: event.type === "question_asked" ? event.questions.map(({ question }) => question).join("\n") : describe(event.action),
        decision: pending ? { kind: "agent", role: bot, request } : undefined,
      });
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
      decision: { kind: "agent", role, request: pending.requestId },
    });
  }

  docs.forEach((doc) => {
    const editor = editors.get(doc.path);
    // Only attribute a file when its modification followed a recorded edit, with room for clock precision.
    const role = editor && doc.at_ms >= editor.at - 1000 && doc.at_ms - editor.at <= 120_000 ? editor.role : undefined;
    rows.push({ key: `doc-${doc.path}`, type: "document", doc, at: doc.at_ms, role, label: t("Document updated") });
  });
  inbox.forEach(({ card, author, since_ms }) => rows.push({
    key: `decision-${card.id}`, type: "decision", at: since_ms ?? 0, role: author,
    label: t("Waiting for your decision"), text: card.title,
    decision: { kind: "artifact", id: card.id },
  }));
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
    if (previous?.type === "operation" && row.type === "operation" && previous.role === row.role) {
      previous.actions.push(...row.actions);
      previous.until = row.at;
    } else {
      grouped.push(row.type === "operation" ? { ...row, actions: [...row.actions] } : row);
    }
  }
  return grouped;
}
