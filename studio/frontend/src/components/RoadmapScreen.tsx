import { ArrowRight, CalendarDays, Layers, RefreshCw, Route, X } from "lucide-react";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import type { Epic, PlannedSprint, ProductPlan, RoadmapData } from "../data/roadmap";
import { t } from "../lib/i18n";
import { Toolbar } from "./Toolbar";

function EpicButton({ epic, id, selected, onSelect }: {
  epic: Epic | undefined; id: string; selected: string | null; onSelect: (id: string) => void;
}) {
  if (!epic) {
    return <span className="studio-roadmap-epic text-ink-2"><code>{id}</code>{t("Epic not found in the plan")}</span>;
  }
  return (
    <button type="button" className="studio-roadmap-epic" aria-pressed={selected === id} onClick={() => onSelect(id)}>
      <code>{id}</code>
      <span>{epic.title || id}</span>
      <ArrowRight size={14} aria-hidden />
    </button>
  );
}

function SprintStep({ sprint, epics, selected, onSelect }: {
  sprint: PlannedSprint; epics: Map<string, Epic>; selected: string | null; onSelect: (id: string) => void;
}) {
  return (
    <li className="studio-plan-step">
      <div className="studio-plan-step-header">
        <span className="flex items-center gap-2 font-mono text-xs text-ink-2">
          <CalendarDays size={14} aria-hidden /> {t("Sprint {0}", sprint.number)}
        </span>
        <h3>{sprint.theme || t("Sprint {0}", sprint.number)}</h3>
      </div>
      {sprint.epics.length > 0 ? (
        <div className="flex flex-col gap-2">
          {sprint.epics.map((id) => <EpicButton key={id} id={id} epic={epics.get(id)} selected={selected} onSelect={onSelect} />)}
        </div>
      ) : <p className="text-sm text-ink-2">{t("No epics linked")}</p>}
    </li>
  );
}

function Plan({ plan, selected, onSelect }: {
  plan: ProductPlan; selected: string | null; onSelect: (selected: string | null) => void;
}) {
  const indexed = new Map(plan.epics.map((epic) => [epic.id, epic]));
  const scheduled = new Set(plan.sprints.flatMap((sprint) => sprint.epics));
  const unplanned = plan.epics.filter((epic) => !scheduled.has(epic.id));
  const epic = selected ? indexed.get(selected) : undefined;
  const themes = epic ? plan.sprints.filter((sprint) => sprint.epics.includes(epic.id)) : [];
  return (
    <div className="studio-roadmap-layout" data-inspecting={!!epic}>
      <section className="studio-roadmap-plan" aria-label={t("Product plan")}>
        <header className="studio-plan-heading">
          <div className="flex items-center gap-2">
            <Route size={18} className="text-primary-text" aria-hidden />
            <h2>{t("Product plan")}</h2>
          </div>
          <code>{plan.path}</code>
        </header>
        {plan.method && <div className="prose-doc studio-plan-method"><Markdown>{plan.method}</Markdown></div>}
        {plan.sprints.length ? (
          <ol className="studio-plan-track">
            {plan.sprints.map((sprint) => <SprintStep key={sprint.number} sprint={sprint} epics={indexed} selected={selected} onSelect={onSelect} />)}
          </ol>
        ) : <p className="text-sm text-ink-2">{t("No sprint themes in the product plan yet.")}</p>}
        {unplanned.length > 0 && (
          <section className="studio-plan-followup">
            <h3><Layers size={15} aria-hidden /> {t("Epics without a sprint")}</h3>
            <div className="studio-plan-unassigned">
              {unplanned.map((item) => <EpicButton key={item.id} id={item.id} epic={item} selected={selected} onSelect={onSelect} />)}
            </div>
          </section>
        )}
        {plan.after_launch && (
          <section className="studio-plan-followup">
            <h3>{t("After launch")}</h3>
            <div className="prose-doc"><Markdown>{plan.after_launch}</Markdown></div>
            <code>docs/product/mvp-manifesto.md</code>
          </section>
        )}
      </section>
      {epic && (
        <aside className="studio-roadmap-inspector" aria-label={t("Epic details")}>
          <header className="flex items-center justify-between gap-3">
            <code>{epic.id}</code>
            <Button type="button" variant="ghost" size="sm" aria-label={t("Close epic details")} onClick={() => onSelect(null)}>
              <X size={16} aria-hidden />
            </Button>
          </header>
          <h2>{epic.title || epic.id}</h2>
          {epic.body && <div className="prose-doc"><Markdown>{epic.body}</Markdown></div>}
          <h3 className="mt-4 text-sm font-semibold">{t("Sprint themes")}</h3>
          {themes.length ? (
            <ul className="flex flex-col gap-1 text-sm text-ink-2">
              {themes.map((sprint) => <li key={sprint.number}>{t("Sprint {0}", sprint.number)}{sprint.theme && ` · ${sprint.theme}`}</li>)}
            </ul>
          ) : <p className="text-sm text-ink-2">{t("This epic is not assigned to a sprint theme.")}</p>}
          <code>{plan.path}</code>
        </aside>
      )}
    </div>
  );
}

export function RoadmapScreen({ data, repo, onSprints, onDocuments }: {
  data: RoadmapData; repo: string; onSprints: () => void; onDocuments: () => void;
}) {
  const [plan, setPlan] = useState<ProductPlan | null>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  useEffect(() => {
    let current = true;
    setError("");
    data.read().then(
      (value) => { if (current) setPlan(value); },
      (failure: unknown) => { if (current) setError(String(failure)); },
    );
    return () => { current = false; };
  }, [data, revision]);
  return (
    <main className="studio-planning flex min-w-0 flex-1 flex-col" data-tour="roadmap">
      <Toolbar title={t("Roadmap")} breadcrumb={repo} description={t("See the epics and sprint themes from your product plan.")}>
        <Button variant="ghost" size="sm" onClick={reload} aria-label={t("Refresh plan")}><RefreshCw size={15} /></Button>
        <Button variant="outline" size="sm" onClick={onSprints}>{t("Open sprints")} <ArrowRight size={14} /></Button>
      </Toolbar>
      <div className="studio-planning-scroll">
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        {plan === undefined && !error && <p role="status" className="text-sm text-ink-2">{t("Reading the product plan…")}</p>}
        {plan === null && !error && (
          <section className="studio-planning-empty">
            <Route size={22} className="text-primary-text" aria-hidden />
            <h2>{t("No product plan yet")}</h2>
            <p>{t("Discovery writes the roadmap to")} <code>docs/product/scrum.md</code>.</p>
            <Button variant="outline" size="sm" onClick={onDocuments}>{t("Open documents")}</Button>
          </section>
        )}
        {plan && <Plan plan={plan} selected={selected} onSelect={setSelected} />}
      </div>
    </main>
  );
}
