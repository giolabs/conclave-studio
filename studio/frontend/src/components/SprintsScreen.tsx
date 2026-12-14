// Sprints: each sprint document with its dates and how far the tasks of its specs are.
import { statusName } from "../lib/format";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "../lib/api";
import type { BoardCard, DocRow } from "../lib/types";
import { statusTone } from "./DocumentsScreen";
import { Toolbar } from "./Toolbar";
import { Pill } from "./shared";
import { plural, t } from "../lib/i18n";
import { Button } from "@/components/ui/button";

/** The tasks of one spec on the board ("SPEC-0002 · T1"), and how many are done. */
function progress(spec: string, cards: BoardCard[]): { done: number; total: number } {
  const tasks = cards.filter((c) => c.status === null && c.id.startsWith(`${spec} · `));
  return { done: tasks.filter((t) => t.stage === "done").length, total: tasks.length };
}

function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  const share = total ? Math.round((done / total) * 100) : 0;
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-1 w-[120px] shrink-0 overflow-hidden rounded-full bg-hover">
      <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
    </span>
  );
}

function SpecRow({ spec, docs, cards, onOpen }: { spec: string; docs: DocRow[]; cards: BoardCard[]; onOpen: (id: string) => void }) {
  const doc = docs.find((d) => d.id === spec);
  const { done, total } = progress(spec, cards);
  return (
    <li>
      <button onClick={() => onOpen(spec)} className="flex h-9 w-full items-center gap-3 border-t border-line px-3 text-left hover:bg-hover">
        <span className="w-[92px] shrink-0 font-mono text-2xs font-semibold text-ink">{spec}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-ink">{doc?.title}</span>
        {doc && (
          <Pill tone={statusTone("spec", doc.status)}>
            <span className="capitalize">{statusName(doc.status)}</span>
          </Pill>
        )}
        <span className="w-[76px] shrink-0 text-right font-mono text-2xs text-ink-2">{total ? t("{0}/{1} tasks", done, total) : t("no tasks")}</span>
        <Bar done={done} total={total} label={t("{0} tasks done", spec)} />
      </button>
    </li>
  );
}

function Sprint({ sprint, docs, cards, onOpen }: { sprint: DocRow; docs: DocRow[]; cards: BoardCard[]; onOpen: (id: string) => void }) {
  const all = sprint.specs.map((s) => progress(s, cards));
  const done = all.reduce((n, p) => n + p.done, 0);
  const total = all.reduce((n, p) => n + p.total, 0);
  return (
    <section aria-label={sprint.id} className="rounded-xl border border-line bg-surface">
      <header className="flex items-center gap-2.5 px-3 py-3">
        <span className="font-mono text-2xs font-semibold text-ink">{sprint.id}</span>
        <h2 className="min-w-0 truncate text-sm font-semibold text-ink">{sprint.title}</h2>
        <Pill tone={statusTone("sprint", sprint.status)}>
          <span className="capitalize">{statusName(sprint.status)}</span>
        </Pill>
        {sprint.grey_zones > 0 && <Pill tone="needs-po">{plural(sprint.grey_zones, "{0} grey zone", "{0} grey zones")}</Pill>}
        <span className="flex-1" />
        <span className="font-mono text-2xs text-ink-2">{`${sprint.start ?? t("no start")} → ${sprint.end ?? t("no end")}`}</span>
        <span className="font-mono text-2xs text-ink-2">{t("{0}/{1} tasks", done, total)}</span>
        <Bar done={done} total={total} label={t("{0} tasks done", sprint.id)} />
        <Button variant="outline" size="sm" onClick={() => onOpen(sprint.id)}>
          {t("Open")}{" "}<ArrowUpRight size={12} />
        </Button>
      </header>
      {sprint.specs.length === 0 ? (
        <p className="border-t border-line px-3 py-2.5 text-xs text-ink-3">{t("This sprint names no specs yet. List them under its Specs section.")}</p>
      ) : (
        <ul>
          {sprint.specs.map((s) => (
            <SpecRow key={s} spec={s} docs={docs} cards={cards} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function SprintsScreen({ cards, onOpen }: { cards: BoardCard[]; onOpen: (id: string) => void }) {
  const api = useApi();
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.documents().then(setDocs, (e: unknown) => setError(String(e)));
  }, [api]);
  const sprints = docs?.filter((d) => d.kind === "sprint").reverse() ?? [];
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Sprints")} breadcrumb={plural(sprints.length, "{0} sprint", "{0} sprints")} />
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-5">
        {sprints.map((s) => (
          <Sprint key={s.id} sprint={s} docs={docs ?? []} cards={cards} onOpen={onOpen} />
        ))}
        {docs && sprints.length === 0 && (
          <p className="text-xs text-ink-3">
            {t("No sprints yet. Run")}{" "}<code className="font-mono">conclave new sprint "Sprint 1"</code>{" "}{t("in the repo and list its specs.")}
          </p>
        )}
      </div>
    </main>
  );
}
