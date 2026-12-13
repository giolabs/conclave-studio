import { useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { plural, t } from "../lib/i18n";
import type { Imported } from "../lib/types";

/** Converts the Scrum plugin's documents with `conclave import scrum`: shows what it would
 *  write first, then writes it on a new branch. Nothing is committed. */
export function ImportScrum({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const [plan, setPlan] = useState<Imported | null>(null);
  const [done, setDone] = useState<Imported | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.importScrum(true).then(setPlan, (e: unknown) => setError(String(e)));
  }, [api]);
  const convert = () => {
    setBusy(true);
    api.importScrum(false).then(setDone, (e: unknown) => setError(String(e))).finally(() => setBusy(false));
  };
  const files = (done ?? plan)?.files ?? [];
  return (
    <section aria-label={t("Convert to conclave format")} className="flex flex-col gap-3 border-b border-line bg-subtle px-6 py-4 text-xs">
      <h2 className="text-sm font-semibold text-ink">{t("Convert to conclave format")}</h2>
      {done ? (
        <p role="status" className="text-ink-2">
          {done.branch
            ? t("{0} written on branch {1}. Nothing is committed: review them in Documents, answer their grey zones and commit.", plural(done.written, "{0} document", "{0} documents"), done.branch)
            : t("{0} written. Nothing is committed: review them in Documents, answer their grey zones and commit.", plural(done.written, "{0} document", "{0} documents"))}
        </p>
      ) : (
        <p className="text-ink-2">{t("Each ADR, story and sprint becomes a conclave document in a new branch. The plugin's files stay as they are. What the plugin did not record becomes a grey zone for you, and accepted ADRs come back as proposed so you accept them again.")}</p>
      )}
      {error && <p role="alert" className="text-bad">{error}</p>}
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto font-mono text-2xs">
        {files.map((f) => (
          <li key={f.to} className="truncate text-ink-2">
            {f.from} → <span className="text-ink">{f.to}</span>
            {f.exists && <span className="text-ink-3"> {t("(imported before, left as it is)")}</span>}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {!done && (
          <button disabled={!plan || busy} onClick={convert} className="flex h-7 items-center rounded-full bg-primary px-[11px] text-sm font-semibold text-primary-foreground disabled:opacity-50">
            {busy ? t("Converting…") : t("Convert on a new branch")}
          </button>
        )}
        <button onClick={onClose} className="flex h-7 items-center rounded-full border border-line px-[11px] text-sm text-ink">
          {done ? t("Close") : t("Cancel")}
        </button>
      </div>
    </section>
  );
}
