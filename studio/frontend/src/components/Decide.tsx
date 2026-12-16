// Pieces shared by the Decision inbox and Document detail: grey-zone questions, the Verify
// panel and the accept / request-changes bar.
import { Archive, Check, LockOpen, MessageSquare, Play, RefreshCw, ShieldCheck, Star, TriangleAlert, X } from "lucide-react";
import Markdown from "react-markdown";
import { useState } from "react";
import { useApi } from "../lib/api";
import type { Impact, Outcome, Question } from "../lib/types";
import { plural, t } from "../lib/i18n";

function QuestionText({ children }: { children: string }) {
  return <Markdown skipHtml allowedElements={["p", "strong", "em", "code"]} unwrapDisallowed
    components={{ p: ({ children }) => <span>{children}</span> }}>{children}</Markdown>;
}

/** A grey zone to answer: pick an option, or, when the bot left none, write the answer. */
export function QuestionCard({ q, n, picked, onPick }: { q: Question; n: number; picked: string | undefined; onPick: (key: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 flex flex-col gap-1.5">
        <span className="w-fit rounded bg-needs-po-soft px-1.5 py-0.5 font-mono text-2xs font-semibold text-needs-po">GZ-{n}</span>
        <span className="text-sm font-semibold text-ink"><QuestionText>{q.text}</QuestionText></span>
      </legend>
      {q.options.length === 0 && (
        <textarea
          aria-label={t("Your answer")}
          value={picked ?? ""}
          onChange={(e) => onPick(e.target.value)}
          rows={2}
          placeholder={t("No options here: write your answer, or request changes and ask the bot for options.")}
          className="resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-primary"
        />
      )}
      {q.options.map((o) => {
        const on = picked === o.key;
        return (
          <label key={o.key} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-[9px] ${on ? "border-primary bg-primary-soft shadow-[inset_0_0_0_0.5px_var(--accent)]" : "border-line bg-surface hover:border-line-strong"}`}>
            <input type="radio" name={`q-${q.line}`} className="sr-only" checked={on} onChange={() => onPick(o.key)} />
            <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${on ? "bg-primary" : "border-[1.5px] border-line-strong"}`}>{on && <span className="h-[5px] w-[5px] rounded-full bg-primary-foreground" />}</span>
            <span className="flex-1 text-sm font-medium text-ink">
              {o.key}) <QuestionText>{o.text}</QuestionText>
            </span>
            {o.recommended && (
              <span className="flex items-center gap-1 text-2xs font-medium text-primary-text">
                <Star size={12} className="text-primary" />{" "}{t("Recommended")}
              </span>
            )}
          </label>
        );
      })}
    </fieldset>
  );
}

const EFFECT_ICONS = { status: RefreshCw, unblocks: LockOpen, replaces: Archive, warning: TriangleAlert };

/** "If you accept": what the repo says accepting this document changes. */
export function ImpactPanel({ impact }: { impact: Impact[] }) {
  if (impact.length === 0) return null;
  return (
    <section aria-label={t("If you accept")} className="flex flex-col gap-2">
      <h3 className="text-2xs font-semibold text-ink-3">{t("If you accept")}</h3>
      <ul className="flex flex-col gap-2">
        {impact.map((i) => {
          const Icon = EFFECT_ICONS[i.effect];
          return (
            <li key={`${i.id}-${i.effect}-${i.note}`} className="flex gap-2">
              <Icon size={13} className={`mt-px shrink-0 ${i.effect === "warning" ? "text-needs-po" : "text-ink-3"}`} />
              <span className="flex min-w-0 flex-col gap-px">
                <span className="font-mono text-2xs font-semibold text-ink">{i.id}</span>
                <span className="text-xs leading-[1.35] text-ink-2">{i.note}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** How much of the document has no grey zone left, as the design's two-part bar. */
export function ReadyPanel({ clear, total }: { clear: number; total: number }) {
  if (total === 0) return null;
  const open = total - clear;
  return (
    <section aria-label={t("Ready to accept")} className="flex flex-col gap-2">
      <h3 className="text-2xs font-semibold text-ink-3">{t("Ready to accept")}</h3>
      <div role="progressbar" aria-label={t("Sections without grey zones")} aria-valuenow={clear} aria-valuemin={0} aria-valuemax={total} className="flex h-1.5 gap-0.5">
        {clear > 0 && <span className="rounded-full bg-ok" style={{ flex: clear }} />}
        {open > 0 && <span className="rounded-full bg-idle" style={{ flex: open }} />}
      </div>
      <p className="flex gap-2.5 text-xs">
        <span className="text-ok">{plural(clear, "{0} section clear", "{0} sections clear")}</span>
        {open > 0 && <span className="text-ink-2">{t("{0} with grey zones", open)}</span>}
      </p>
    </section>
  );
}

export function VerifyPanel({ id, commands }: { id: string; commands: string[] }) {
  const api = useApi();
  const [result, setResult] = useState<Outcome[] | string | null>(null);
  const run = () => {
    setResult(null);
    api.runCheck(id).then(setResult, (e: unknown) => setResult(String(e)));
  };
  return (
    <section aria-label={t("Verify")} className="flex flex-col gap-2">
      <h3 className="text-2xs font-semibold text-ink-3">{t("Verify")}</h3>
      {commands.length === 0 ? (
        <p className="text-xs text-ink-3">{t("No Verify commands.")}</p>
      ) : (
        <>
          <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-[9px] py-[7px] font-mono text-2xs">
            <span className="text-ink-3">$</span>
            <span className="flex-1 text-ink">conclave check {id}</span>
            <button onClick={run} aria-label={t("Run conclave check {0}", id)} className="text-ink-2 hover:text-ink">
              <Play size={12} />
            </button>
          </div>
          {typeof result === "string" && <p className="text-xs text-bad">{result}</p>}
          {Array.isArray(result) && (
            <ul className="flex flex-col gap-1 text-xs">
              {result.map((r) => (
                <li key={r.command} className="flex items-start gap-1.5">
                  {r.ok ? <Check size={12} className="mt-0.5 text-ok" /> : <X size={12} className="mt-0.5 text-bad" />}
                  <span className="font-mono text-ink-2">{r.command}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

interface BarProps {
  id: string;
  canAccept: boolean;
  blockedBy: string | null;
  pending: number;
  onDone: () => void;
  onSave?: (note: string) => Promise<void>;
}

/** Note field plus Request changes, Save answers and Accept. Accepting opens the native dialog. */
export function DecisionBar({ id, canAccept, blockedBy, pending, onDone, onSave }: BarProps) {
  const api = useApi();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const act = async (action: () => Promise<unknown>) => {
    setSaving(true);
    setError(null);
    try {
      const result = await action();
      if (result === null) return;
      setNote("");
      onDone();
    } catch (error) {
      setError(String(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col border-t border-line bg-toolbar">
      <label className="mx-6 mt-3 flex h-[34px] items-center gap-2 rounded-lg border border-line bg-subtle px-2.5">
        <MessageSquare size={13} className="text-ink-3" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Add a note for the bot (needed to request changes)")} className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
      </label>
      <div className="flex h-14 items-center gap-3 px-6">
        <ShieldCheck size={14} className="text-ink-3" />
        <span className="flex-1 text-xs text-ink-2">{error ?? blockedBy ?? t("Accepting writes the new status to the repo as you. Bots cannot do this.")}</span>
        <button disabled={saving || !note.trim()} onClick={() => void act(() => api.requestChanges(id, note))} className="h-7 rounded-full border border-line-strong bg-surface px-[11px] text-sm font-medium text-ink disabled:opacity-50">
          {t("Request changes")}
        </button>
        {onSave && pending > 0 && (
          <button disabled={saving} onClick={() => void act(() => onSave(note))} className="h-7 rounded-full border border-primary bg-primary-soft px-[11px] text-sm font-semibold text-primary-text">
            {plural(pending, "Save {0} answer", "Save {0} answers")}
          </button>
        )}
        <button disabled={saving || !canAccept} onClick={() => void act(() => api.accept(id))} className="flex h-7 items-center gap-1.5 rounded-full bg-primary px-[11px] text-sm font-semibold text-primary-foreground disabled:opacity-50">
          <Check size={13} />{" "}{t("Accept")}{" "}{id}
        </button>
      </div>
    </div>
  );
}
