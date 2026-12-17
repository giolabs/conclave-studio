import { MessageCircleQuestion } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "../lib/api";
import type { BotLive, BotQuestion, Bots } from "../lib/bots";
import { ROLES } from "../lib/format";
import { t } from "../lib/i18n";
import type { Role } from "../lib/types";
import { Button } from "@/components/ui/button";


type Picks = Record<string, string[]>;

/** What goes back to the bot for one question: the chosen labels, or the PO's own words. */
function answerOf(q: BotQuestion, picks: Picks, own: Record<string, string>): string | null {
  const words = own[q.question]?.trim();
  if (words) return words;
  const chosen = picks[q.question] ?? [];
  return chosen.length ? chosen.join(", ") : null;
}

function Options({ q, picks, setPicks }: { q: BotQuestion; picks: Picks; setPicks: (p: Picks) => void }) {
  const chosen = picks[q.question] ?? [];
  const toggle = (label: string) => {
    const next = q.multiSelect ? (chosen.includes(label) ? chosen.filter((l) => l !== label) : [...chosen, label]) : [label];
    setPicks({ ...picks, [q.question]: next });
  };
  return (
    <div role={q.multiSelect ? "group" : "radiogroup"} aria-label={q.question} className="flex flex-col gap-1.5">
      {q.options.map((o) => (
        <label key={o.label} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 ${chosen.includes(o.label) ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
          <input type={q.multiSelect ? "checkbox" : "radio"} name={q.question} checked={chosen.includes(o.label)} onChange={() => toggle(o.label)} className="mt-0.5 accent-[var(--accent)]" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-ink">{t(o.label)}</span>
            {o.description && <span className="text-xs text-ink-2">{o.description}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** One bot's questions, answered together. Bots never decide for the PO, so nothing is preselected. */
function restoreDraft(key?: string): { picks: Picks; own: Record<string, string> } {
  try {
    const decoded = key && sessionStorage.getItem(key);
    if (decoded) {
      const draft = JSON.parse(decoded);
      if (draft?.picks && draft?.own) return draft;
    }
  } catch { /* A stale draft must not prevent answering. */ }
  return { picks: {}, own: {} };
}

function Asking({ role, live, onError, onAnswered, draftKey, required }: {
  role: Role; live: BotLive; onError: (e: string) => void; onAnswered: () => void; draftKey?: string; required: boolean;
}) {
  const api = useApi();
  const [draft] = useState(() => restoreDraft(draftKey));
  const [picks, setPicks] = useState<Picks>(draft.picks);
  const [own, setOwn] = useState<Record<string, string>>(draft.own);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (draftKey) sessionStorage.setItem(draftKey, JSON.stringify({ picks, own }));
  }, [draftKey, picks, own]);
  const asked = live.question;
  if (!asked) return null;
  const answers = Object.fromEntries(asked.questions.map((q) => [q.question, answerOf(q, picks, own)]));
  const complete = Object.values(answers).every((a) => a !== null);
  const send = (skip = false) => {
    setSending(true);
    const result = skip ? api.approve(role, asked.requestId, false)
      : api.answerQuestions(role, asked.requestId, answers as Record<string, string>);
    void result.then(() => {
      if (draftKey) sessionStorage.removeItem(draftKey);
      onAnswered();
    }, (e: unknown) => onError(t(String(e)))).finally(() => setSending(false));
  };
  return (
    <article aria-label={t("{0} asks you", ROLES[role].name)} className="needs-po flex flex-col gap-3 rounded-xl border border-needs-po bg-needs-po-soft px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
        <MessageCircleQuestion size={14} className="text-needs-po" /> {t("{0} asks you", ROLES[role].name)}
      </p>
      {asked.questions.map((q) => (
        <section key={q.question} className="flex flex-col gap-2">
          {q.header && <span className="text-2xs font-semibold tracking-wide text-ink-3 uppercase">{q.header}</span>}
          <p className="text-sm text-ink">{q.question}</p>
          <Options q={q} picks={picks} setPicks={setPicks} />
          <input
            aria-label={t("Your own answer to: {0}", q.question)}
            value={own[q.question] ?? ""}
            onChange={(e) => setOwn({ ...own, [q.question]: e.target.value })}
            placeholder={t("Or write your own answer")}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink outline-none placeholder:text-ink-3"
          />
        </section>
      ))}
      <div className="flex items-center justify-end gap-2">
        {required && <span className="mr-auto text-xs text-ink-2">{t("{0} of {1} answered", Object.values(answers).filter((x) => x !== null).length, asked.questions.length)}</span>}
        {!required && <Button variant="outline" size="sm" disabled={sending} onClick={() => send(true)}>{t("Don't answer")}</Button>}
        <Button size="sm" disabled={!complete || sending} onClick={() => send()}>{t("Send answer")}</Button>
      </div>
    </article>
  );
}

/** Bots waiting for the PO to answer their questions. */
export function BotQuestions({ bots, onError, discoveryPath }: { bots: Bots; onError: (e: string) => void; discoveryPath?: string }) {
  // Answered here, until the bot's next event says so.
  const [answered, setAnswered] = useState<Partial<Record<Role, BotLive["question"]>>>({});
  const asking = (Object.entries(bots) as [Role, BotLive][]).filter(([role, live]) => live?.question && live.question !== answered[role]);
  if (asking.length === 0) return null;
  return (
    <section aria-label={t("Questions from the bots")} className="flex flex-col gap-2 border-b border-line px-6 py-3">
      {asking.map(([role, live]) => (
        <Asking key={`${role}:${live.sessionId}:${live.question?.requestId}`} role={role} live={live} onError={onError}
          required={Boolean(discoveryPath)}
          draftKey={discoveryPath && `conclave-discovery-question:${discoveryPath}:${live.sessionId}:${live.question?.requestId}`}
          onAnswered={() => setAnswered((previous) => ({ ...previous, [role]: live.question }))} />
      ))}
    </section>
  );
}
