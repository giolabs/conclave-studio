// Sprints: each sprint document with its dates and how far the tasks of its specs are.
import { ROLES, STAGE_LABELS, statusName } from "../lib/format";
import { ArrowRight, ArrowUpRight, CalendarDays } from "lucide-react";
import Markdown from "react-markdown";
import { sprintDay } from "./BoardView";
import { graphiteEnabled } from "./graphite/TitleBar";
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

interface DeliveryProps {
  sprints: DocRow[];
  docs: DocRow[];
  cards: BoardCard[];
  now: number;
  onOpen: (id: string) => void;
}

function Delivery({ sprints, docs, cards, now, onOpen }: DeliveryProps) {
  const [selected, setSelected] = useState<string>();
  const sprint = sprints.find((item) => item.id === selected) ?? sprints.find((item) => item.status === "active") ?? sprints[0];
  const specIds = new Set(sprint.specs);
  const tasks = cards.filter((card) => card.status === null && specIds.has(card.id.split(" · ")[0]));
  const done = tasks.filter((task) => task.stage === "done").length;
  const working = tasks.filter((task) => task.stage === "code" || task.stage === "review").length;
  const needsYou = tasks.filter((task) => task.needs_you).length;
  const currentDay = sprint.status === "active" ? sprintDay(sprint, now) : null;
  const stats = [[t("Tasks"), tasks.length], [t("Done"), done], [t("In progress"), working], [t("Needs you"), needsYou]] as const;
  return (
    <div className="studio-sprints-delivery">
      <section className="studio-sprint-overview" aria-label={sprint.id}>
        <div className="studio-sprint-mark"><CalendarDays size={21} aria-hidden /></div>
        <div className="studio-sprint-info">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-2">
            {sprint.id}
            <Pill tone={statusTone("sprint", sprint.status)}><span className="capitalize">{statusName(sprint.status)}</span></Pill>
            {sprint.grey_zones > 0 && <Pill tone="needs-po">{plural(sprint.grey_zones, "{0} grey zone", "{0} grey zones")}</Pill>}
          </div>
          <h2>{sprint.title}</h2>
          {sprint.goal && <div className="prose-doc studio-sprint-goal"><Markdown>{sprint.goal}</Markdown></div>}
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-2">
            <span className="font-mono">{sprint.start ?? t("no start")} → {sprint.end ?? t("no end")}</span>
            {currentDay && <span>{currentDay}</span>}
            <span>{tasks.length ? t("{0}/{1} tasks", done, tasks.length) : t("no tasks")}</span>
            {tasks.length > 0 && <Bar done={done} total={tasks.length} label={t("{0} tasks done", sprint.id)} />}
          </div>
        </div>
        <dl className="studio-sprint-stats">
          {stats.map(([label, count]) => (
            <div key={label}><dt>{label}</dt><dd>{count}</dd></div>
          ))}
        </dl>
        <Button variant="outline" size="sm" onClick={() => onOpen(sprint.id)}>{t("Open sprint")} <ArrowUpRight size={14} /></Button>
      </section>
      <div className="studio-sprint-details">
        <section className="studio-planning-panel studio-sprint-backlog">
          <header>
            <h2>{t("Sprint backlog")}</h2>
            <code>{sprint.path}</code>
          </header>
          {sprint.specs.length ? (
            <div className="overflow-x-auto">
              <ul className="studio-sprint-specs">
                {sprint.specs.map((spec) => <SpecRow key={spec} spec={spec} docs={docs} cards={cards} onOpen={onOpen} />)}
              </ul>
              {tasks.length > 0 && (
                <table className="studio-sprint-tasks">
                  <thead><tr><th scope="col">{t("Task")}</th><th scope="col">{t("Owner")}</th><th scope="col">{t("State")}</th></tr></thead>
                  <tbody>
                    {tasks.map((task) => (
                      <tr key={task.id}>
                        <td><code>{task.id}</code> <span>{task.title}</span></td>
                        <td>{ROLES[task.holder].name}</td>
                        <td>{STAGE_LABELS[task.stage]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : <p className="p-4 text-sm text-ink-2">{t("This sprint names no specs yet. List them under its Specs section.")}</p>}
        </section>
        <aside className="studio-planning-panel studio-sprint-history" aria-label={t("All sprints")}>
          <header><h2>{t("All sprints")}</h2></header>
          <ul>
            {sprints.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={item === sprint} onClick={() => setSelected(item.id)}>
                  <span className="min-w-0">
                    <code>{item.id}</code>
                    <span className="block truncate text-sm">{item.title}</span>
                  </span>
                  <Pill tone={statusTone("sprint", item.status)}><span className="capitalize">{statusName(item.status)}</span></Pill>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

export function SprintsScreen({ cards, onOpen, now = Date.now(), onRoadmap }: {
  cards: BoardCard[];
  onOpen: (id: string) => void;
  now?: number;
  onRoadmap?: () => void;
}) {
  const api = useApi();
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api.documents().then(
      (result) => { if (current) setDocs(result); },
      (failure: unknown) => { if (current) setError(String(failure)); },
    );
    return () => { current = false; };
  }, [api]);
  const sprints = docs?.filter((d) => d.kind === "sprint").reverse() ?? [];
  if (graphiteEnabled()) {
    return (
      <main className="studio-planning flex min-w-0 flex-1 flex-col" data-tour="sprints">
        <Toolbar title={t("Sprints")} breadcrumb={plural(sprints.length, "{0} sprint", "{0} sprints")} description={t("Track the specs and tasks in your repository’s sprints.")}>
          {onRoadmap && <Button variant="outline" size="sm" onClick={onRoadmap}>{t("Open roadmap")} <ArrowRight size={14} /></Button>}
        </Toolbar>
        <div className="studio-planning-scroll">
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          {!docs && !error && <p role="status" className="text-sm text-ink-2">{t("Reading sprints…")}</p>}
          {docs && (sprints.length > 0 ? (
            <Delivery sprints={sprints} docs={docs} cards={cards} now={now} onOpen={onOpen} />
          ) : (
            <section className="studio-planning-empty">
              <CalendarDays size={22} className="text-primary-text" aria-hidden />
              <h2>{t("No sprints yet")}</h2>
              <p>{t("Plan the first sprint from ready specs with")} <code>/conclave:sprint</code>.</p>
              {onRoadmap && <Button variant="outline" size="sm" onClick={onRoadmap}>{t("Open roadmap")}</Button>}
            </section>
          ))}
        </div>
      </main>
    );
  }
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
