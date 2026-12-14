import { ArrowUpRight, Check, LockKeyhole, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ArchitecturePreview, Diagram } from "../../data/architecture";
import { t } from "../../lib/i18n";
import { FileGraph } from "./FileGraph";

const example = `version: 1
tasks:
  T1:
    add: [src/feature/infrastructure/store.ts]
    change: [src/feature/application/use-case.ts]
    add_dependencies:
      - from: src/feature/infrastructure/store.ts
        to: src/feature/application/use-case.ts
`;

export function InvalidDeclaration({ id, preview, graph, analyzing, onAnalyze, onJump }: {
  id: string;
  preview: ArchitecturePreview;
  graph: Diagram;
  analyzing: boolean;
  onAnalyze: () => void;
  onJump: () => void;
}) {
  const missing = preview.declaration_task;
  const source = preview.declaration_source?.trim().split("\n");
  const tasks = preview.tasks;
  return <div className="studio-invalid-declaration" data-testid="invalid-architecture-declaration">
    <div className="studio-architecture-controls">
      <div role="group" aria-label={t("Architecture view")} className="studio-invalid-mode">
        <span>{t("Current")}</span><button type="button" disabled><LockKeyhole size={12} />{t("Proposed")}</button>
      </div>
      <span>{t("Proposed is unavailable until the declaration is fixed.")}</span>
      <span className="studio-architecture-tag studio-architecture-conflict-button" data-tone="rule"><TriangleAlert size={12} />{t("Declaration error")}</span>
    </div>
    <div className="studio-architecture-layout">
      <div className="studio-architecture-primary">
        <section className="studio-architecture-canvas" aria-label={t("File dependencies")}>
          <header><div><h2>{t("File dependencies")}</h2><span>{t("Current · observed in repository")}</span></div>
            <ul className="studio-architecture-key">
              <li data-type="observed">{t("Observed")}</li>
              {graph.edges.some((edge) => edge.conflicts.length > 0) && <li data-type="conflict">{t("Rule conflict")}</li>}
            </ul></header>
          <FileGraph graph={graph} layout={graph} tasks={[]} compact />
        </section>
        <section className="studio-architecture-canvas studio-invalid-error">
          <div role="alert">
            <h2><TriangleAlert size={16} />{missing ? t("{0} does not exist in this spec", missing) : t("Invalid architecture declaration")}</h2>
            <p>{missing ? t("Architecture changes references {0}, which is missing from this SPEC’s task list.", missing) : preview.declaration_error}</p>
          </div>
          <div className="studio-invalid-evidence">
            <div>
              <h3 className="studio-architecture-kicker">{id} › {t("Architecture changes")}</h3>
              {source && <pre aria-label={t("Declaration as written")}><code>{source.map((line, index) => <span key={index} data-highlight={!!missing && line.trim().split(":")[0] === missing}>{line || " "}</span>)}</code></pre>}
            </div>
            <div className="studio-invalid-tasks">
              <h3 className="studio-architecture-kicker">{t("Tasks in {0}", id)}</h3>
              {tasks.length ? <ul>{tasks.map((task) => <li key={task.id}><code className="studio-architecture-tag">{task.id}</code><span>{task.title}</span></li>)}</ul> : <p>{t("No numbered tasks found.")}</p>}
              <Button variant="outline" size="sm" onClick={onJump}>{t("Go to Architecture changes")}<ArrowUpRight size={13} /></Button>
            </div>
          </div>
        </section>
      </div>
      <aside className="studio-architecture-inspector">
        <section className="studio-architecture-inspector-section">
          <h2>{t("What still works")}</h2>
          <dl className="studio-invalid-status">
            <div><dt>{t("Document")}</dt><dd className="studio-architecture-tag" data-tone="ok"><Check size={11} />{t("Available")}</dd></div>
            <div><dt>{t("Current diagram")}</dt><dd className="studio-architecture-tag" data-tone="ok"><Check size={11} />{t("Available")}</dd></div>
            <div><dt>{t("Proposed diagram")}</dt><dd className="studio-architecture-tag"><LockKeyhole size={11} />{t("Unavailable")}</dd></div>
            <div><dt>{t("Rule checks on the plan")}</dt><dd className="studio-architecture-tag">{t("Not run")}</dd></div>
          </dl>
        </section>
        <section className="studio-architecture-inspector-section">
          <h2>{t("How to fix it")}</h2>
          <p>{missing ? t("Use a task that exists, or restore {0} in the task list. Save the SPEC and check the declaration again.", missing) :
            t("Compare the declaration with the expected YAML shape, correct the reported error and save the SPEC.")}</p>
          <h3 className="studio-architecture-kicker">{t("Expected shape")}</h3>
          <pre className="studio-invalid-example"><code>{example}</code></pre>
          <Button variant="outline" size="sm" disabled={analyzing} className="self-start" onClick={onAnalyze}>
            <RefreshCw size={13} className={analyzing ? "animate-spin" : undefined} />{t("Check declaration again")}
          </Button>
          {analyzing && <p role="status">{t("Analyzing the repository…")}</p>}
        </section>
      </aside>
    </div>
  </div>;
}
