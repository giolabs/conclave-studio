// Grey zones with nothing to pick: assumptions marked [?] (many come from a conversion's
// empty sections) and an empty `applies_to`. The PO writes what the document should say, or
// asks the author bot to fill them in.
import { ArrowUpRight, FileQuestion } from "lucide-react";
import { useState } from "react";
import { isBotBusy, type BotLive } from "../../lib/bots";
import { useApi } from "../../lib/api";
import { ROLES } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Role, Unresolved } from "../../lib/types";

/** What the author bot is told, in English whatever the app's language. */
export function fillPrompt(id: string, unresolved: Unresolved[]): string {
  const items = unresolved.map((u) => (u.field ? `- the \`${u.field}\` frontmatter key` : `- line ${u.line}: ${u.text || "(empty)"}`)).join("\n");
  return `Fill in the grey zones of ${id} that are not open questions:\n${items}\n\nUse the rest of the document and the repository. Write each one where it is and remove its \`[?]\`. Where you cannot know, keep \`[?]\` and add the question with options as indented bullets such as \`  - a) First option\` under \`## Open questions\` for the Product Owner. Do not change the status.`;
}

function Row({ id, u, onDone }: { id: string; u: Unresolved; onDone: () => void }) {
  const api = useApi();
  const [text, setText] = useState(u.text);
  const [error, setError] = useState<string | null>(null);
  const scope = u.field === "applies_to";
  const label = scope ? t("Files it applies to") : u.field ?? t("Line {0}", u.line);
  const explanation = scope ? t("List the files or folders this decision applies to.")
    : u.section === "Scope" ? t("Define what this work covers.")
    : u.section === "Business rules" ? t("Specify the rule the implementation must follow.")
    : u.section === "Tasks" ? t("Describe the work and how to verify it.")
    : t("Replace this placeholder with the missing detail.");
  const save = () => api.resolveGreyZone(id, u.line, u.field, text).then(onDone, (e: unknown) => setError(String(e)));
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <FileQuestion size={15} className="text-primary-text" aria-hidden />
        <strong className="text-sm">{u.section ? t(u.section) : label}</strong>
        {u.section && <span className="font-mono text-2xs text-ink-3">{label}</span>}
      </div>
      <p className="text-xs text-ink-2">{explanation}</p>
      <textarea
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={scope ? 1 : 2}
        placeholder={scope ? "apps/api/**, packages/contracts/**" : t("What the document should say here")}
        className="resize-y rounded-md border border-line bg-subtle px-2.5 py-1.5 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-primary"
      />
      <div className="flex items-center gap-2">
        {error && <p role="alert" className="flex-1 text-2xs text-bad">{error}</p>}
        <span className="flex-1" />
        <button disabled={!text.trim() || (!scope && text.trim() === u.text)} onClick={save} className="h-6 rounded-full border border-primary bg-primary-soft px-2.5 text-xs font-semibold text-primary-text disabled:opacity-50">
          {t("Save")}
        </button>
      </div>
    </li>
  );
}

export function UnresolvedGreyZones({ id, author, unresolved, live, onOpen, onDone }: { id: string; author: Role; unresolved: Unresolved[]; live?: BotLive; onOpen: (id: string) => void; onDone: () => void }) {
  const api = useApi();
  const [starting, setStarting] = useState(false);
  const busy = starting || isBotBusy(live);
  const [error, setError] = useState<string | null>(null);
  const ask = () => {
    setStarting(true);
    setError(null);
    const label = t("Fill in the {0} unresolved grey zones", unresolved.length);
    const prompt = fillPrompt(id, unresolved);
    const job = api.fillGreyZones ? api.fillGreyZones(id, prompt, label) : api.runBot(author, prompt, { text: label, about: id });
    void job.then(onDone).catch((e: unknown) => setError(String(e))).finally(() => setStarting(false));
  };
  return (
    <section aria-label={t("Also unresolved")} className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-ink">{t("Fields to complete · {0}", unresolved.length)}</h3>
      <p className="text-xs text-ink-3">{t("Write what the document should say, or let the bot fill them in from the repository.")}</p>
      <ul className="flex flex-col gap-1.5">
        {unresolved.map((u) => (
          <Row key={JSON.stringify(u)} id={id} u={u} onDone={onDone} />
        ))}
      </ul>
      {error && <p role="alert" className="text-2xs text-bad">{error}</p>}
      <div className="flex items-center gap-3">
        <button disabled={busy} onClick={ask} className="h-7 rounded-full border border-line-strong bg-surface px-[11px] text-xs font-medium text-ink disabled:opacity-50">
          {busy ? t("{0} is on it", ROLES[author].name) : t("Ask the {0} to fill them in", ROLES[author].name)}
        </button>
        <button onClick={() => onOpen(id)} className="flex items-center gap-1 text-xs text-ink-2 hover:text-ink">
          {t("Open document")}{" "}<ArrowUpRight size={12} />
        </button>
      </div>
    </section>
  );
}
