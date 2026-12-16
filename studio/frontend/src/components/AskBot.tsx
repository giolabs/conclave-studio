// The chat column of Document detail: the PO asks the document's author about it. Each
// question is a bot run that answers without editing files; the answer streams in live, and
// the last exchanges about the document come back from the bot's kept conversation.
import { HidePanel, Rail, Resizer, usePanel } from "../lib/resize";
import { CornerDownLeft, PanelRight } from "lucide-react";
import { useState } from "react";
import { useApi } from "../lib/api";
import { isBotBusy, type BotLive } from "../lib/bots";
import { type Exchange, type HistoryEntry, exchanges } from "../lib/history";
import { ROLES } from "../lib/format";
import { BotText } from "./shared";
import type { DocumentView, Role } from "../lib/types";
import { Avatar } from "./Avatar";
import { t } from "../lib/i18n";

const SUGGESTIONS = [t("Explain the rules"), t("Alternatives considered")];

/** Ideas come from the PM bot; ADRs, specs and sprints from the Tech Lead bot. */
export function authorOf(doc: DocumentView): Role {
  return doc.kind === "idea" ? "pm" : "tech_lead";
}

export function questionPrompt(doc: DocumentView, question: string): string {
  // The prompt goes to the bot, so it stays in English whatever the app's language.
  return `Answer the Product Owner's question about ${doc.id} (${doc.path}). Reply in a few sentences and do not edit any file.\n\nQuestion: ${question}`;
}

/** How many earlier exchanges about the document the chat shows. */
const KEPT = 10;

/** A question the PO sent in this window, with the bot's last words when it was sent. */
interface Sent {
  text: string;
  at: number;
  before: string | null;
}

/** One exchange from the kept conversation: the question and what the bot answered. */
function Kept({ x, role }: { x: Exchange; role: Role }) {
  const said = x.replies.flatMap((r) => (r.event?.type === "text" ? [r.event.text] : r.event?.type === "turn_completed" && !r.event.ok ? [t("stopped: {0}", r.event.summary)] : []));
  return (
    <>
      <Question text={x.asked.asked?.text ?? ""} />
      {said.map((text, i) => (
        <div key={i} className="flex gap-[9px]">
          <Avatar role={role} size={20} />
          <BotText testId="bot-kept" text={text} className="min-w-0 flex-1" />
        </div>
      ))}
    </>
  );
}

function Question({ text }: { text: string }) {
  return <p className="max-w-[85%] self-end rounded-xl bg-primary-soft px-2.5 py-[7px] text-sm leading-[1.45] text-ink">{text}</p>;
}

/** The chat's state: the kept exchanges about the document, questions sent here that are not
 *  kept yet, the live answer, and `send`. */
function useConversation(doc: DocumentView, role: Role, live: BotLive | undefined, history: HistoryEntry[]) {
  const api = useApi();
  const [sent, setSent] = useState<Sent[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const busy = sending || isBotBusy(live);
  const send = (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    setSending(true);
    const before = live?.lastText ?? null;
    api.runBot(role, questionPrompt(doc, q), { text: q, about: doc.id }).then(
      () => {
        setSent((a) => [...a, { text: q, at: Date.now(), before }]);
        setText("");
        setError(null);
      },
      (e: unknown) => setError(String(e)),
    ).finally(() => setSending(false));
  };
  const kept = exchanges(history, role, doc.id, KEPT);
  // Questions sent here that the kept conversation does not have yet.
  const waiting = sent.filter((q) => !kept.some((x) => x.asked.asked?.text === q.text && x.asked.at_ms >= q.at - 60_000));
  const last = waiting[waiting.length - 1];
  const fresh = live?.lastText && live.lastText !== last?.before ? live.lastText : null;
  // The last kept question is still being answered when its turn has not ended.
  const open = kept.length > 0 && !kept[kept.length - 1].replies.some((r) => r.event?.type === "turn_completed");
  // The bot's words as they come, while a question asked here is being answered.
  const answer = last || (busy && open) ? live?.streaming || (last ? fresh : null) : null;
  return { kept, waiting, answer, busy, send, text, setText, error };
}

export function AskBot({ doc, role = authorOf(doc), live, history = [], onClose }: {
  doc: DocumentView; role?: Role; live: BotLive | undefined; history?: HistoryEntry[]; onClose?: () => void;
}) {
  const name = ROLES[role].name;
  const { kept, waiting, answer, busy, send, text, setText, error } = useConversation(doc, role, live, history);
  const panel = usePanel("ask", 300, 260, 560);
  if (panel.collapsed && !onClose) {
    return (
      <Rail panel={panel} side="right" label={t("Show chat")}>
        <PanelRight size={15} />
      </Rail>
    );
  }
  return (
    <aside aria-label={t("Ask {0}", name)} style={{ width: onClose ? 300 : panel.width }} className={`relative flex shrink-0 flex-col border-l border-line bg-window ${onClose ? "studio-decision-chat" : ""}`}>
      {!onClose && <Resizer panel={panel} edge="left" label={t("Resize chat")} />}
      <header className="flex h-11 shrink-0 items-center gap-[9px] border-b border-line px-4">
        <Avatar role={role} size={22} status={live?.status ?? "idle"} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-xs font-semibold text-ink">{name}</span>
          <span className="text-2xs text-ink-3">{t("Author")}</span>
        </div>
        <HidePanel onClick={onClose ?? panel.toggle} label={t("Hide chat")} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        {kept.length === 0 && waiting.length === 0 && <p className="text-xs leading-[1.45] text-ink-3">{t("Ask {0} why it wrote {1} this way. It answers here and changes nothing.", name, doc.id)}</p>}
        {kept.map((x) => (
          <Kept key={x.asked.at_ms} x={x} role={role} />
        ))}
        {waiting.map((q) => (
          <Question key={q.at} text={q.text} />
        ))}
        {answer && (
          <div className="flex gap-[9px]">
            <Avatar role={role} size={20} />
            <BotText testId="bot-answer" text={answer} className={`min-w-0 flex-1 ${live?.streaming ? "caret" : ""}`} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-line px-4 py-3">
        {error && <p role="alert" className="text-2xs text-bad">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} disabled={busy} onClick={() => send(s)} className="rounded-full border border-line-strong px-2 py-[3px] text-2xs text-ink-2 hover:text-ink disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
        <label className="flex h-[34px] items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-ink-3 focus-within:border-primary">
          <input aria-label={t("Ask {0} about {1}", name, doc.id)} disabled={busy} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send(text)} placeholder={busy ? t("{0} is working…", name) : t("Ask {0} about this document", name)} className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
          <button type="button" aria-label={t("Send question")} title={t("Send question")} disabled={busy || !text.trim()}
            className="disabled:opacity-50" onClick={() => send(text)}><CornerDownLeft size={13} /></button>
        </label>
      </div>
    </aside>
  );
}
