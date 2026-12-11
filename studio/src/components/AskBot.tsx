// The chat column of Document detail: the PO asks the document's author about it. Each
// question is a bot run that answers without editing files; the answer streams in live.
import { HidePanel, Rail, Resizer, usePanel } from "../lib/resize";
import { CornerDownLeft, PanelRight } from "lucide-react";
import { useState } from "react";
import { useApi } from "../lib/api";
import type { BotLive } from "../lib/bots";
import { ROLES } from "../lib/format";
import { BotText } from "./ui";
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

export function AskBot({ doc, live }: { doc: DocumentView; live: BotLive | undefined }) {
  const api = useApi();
  const role = authorOf(doc);
  const name = ROLES[role].name;
  const [asked, setAsked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = live !== undefined && ["thinking", "working", "waiting_for_po", "paused"].includes(live.status);
  const send = (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    api.runBot(role, questionPrompt(doc, q)).then(
      () => {
        setAsked((a) => [...a, q]);
        setText("");
        setError(null);
      },
      (e: unknown) => setError(String(e)),
    );
  };
  const panel = usePanel("ask", 300, 260, 560);
  // Only what the bot said after the first question belongs to this conversation.
  const answer = asked.length > 0 ? live?.streaming || live?.lastText : null;
  if (panel.collapsed) {
    return (
      <Rail panel={panel} side="right" label={t("Show chat")}>
        <PanelRight size={15} />
      </Rail>
    );
  }
  return (
    <aside aria-label={t("Ask {0}", name)} style={{ width: panel.width }} className="relative flex shrink-0 flex-col border-l border-line">
      <Resizer panel={panel} edge="left" label={t("Resize chat")} />
      <header className="flex h-11 shrink-0 items-center gap-[9px] border-b border-line px-4">
        <Avatar role={role} size={22} status={live?.status ?? "idle"} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-xs font-semibold text-ink">{name}</span>
          <span className="text-[10.5px] text-ink-3">{t("Author")}</span>
        </div>
        <HidePanel onClick={panel.toggle} label={t("Hide chat")} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
        {asked.length === 0 && <p className="text-xs leading-[1.45] text-ink-3">{t("Ask {0} why it wrote {1} this way. It answers here and changes nothing.", name, doc.id)}</p>}
        {asked.map((q, i) => (
          <p key={i} className="max-w-[85%] self-end rounded-[14px] bg-accent-soft px-2.5 py-[7px] text-[12.5px] leading-[1.45] text-ink">
            {q}
          </p>
        ))}
        {answer && (
          <div className="flex gap-[9px]">
            <Avatar role={role} size={20} />
            <BotText testId="bot-answer" text={answer} className={`min-w-0 flex-1 ${live?.streaming ? "caret" : ""}`} />
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-line px-4 py-3">
        {error && <p role="alert" className="text-[11px] text-bad">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} disabled={busy} onClick={() => send(s)} className="rounded-[10px] border border-line-strong px-2 py-[3px] text-[11px] text-ink-2 hover:text-ink disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
        <label className="flex h-[34px] items-center gap-2 rounded-[10px] border border-line bg-surface px-2.5 text-ink-3 focus-within:border-accent">
          <input aria-label={t("Ask {0} about {1}", name, doc.id)} disabled={busy} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send(text)} placeholder={busy ? t("{0} is working…", name) : t("Ask {0} about this document", name)} className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-3" />
          <CornerDownLeft size={13} />
        </label>
      </div>
    </aside>
  );
}
