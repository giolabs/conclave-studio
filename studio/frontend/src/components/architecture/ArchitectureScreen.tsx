import { ArrowLeft, ArrowUpRight, FileCode2, GitCompare, Paperclip, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { architectureData, type ArchitecturePreview, type Diagram } from "../../data/architecture";
import { t } from "../../lib/i18n";
import { Toolbar } from "../Toolbar";
import { Pill, Segmented } from "../shared";
import { ArchitectureDiagram } from "./Diagram";

type GraphView = "current" | "proposed";

function DependencyList({ diagram, tasks, onAdr }: {
  diagram: Diagram;
  tasks: string[];
  onAdr: (id: string) => void;
}) {
  const matches = (owners: string[]) => tasks.length === 0 || owners.some((owner) => tasks.includes(owner));
  const files = diagram.files.filter((file) => file.change !== "current" && matches(file.tasks));
  const links = diagram.edges.filter((edge) => matches(edge.tasks) && (edge.conflicts.length > 0 || edge.tasks.length > 0));
  return (
    <>
      {files.length > 0 && (
        <section className="studio-architecture-inspector-section">
          <h2>{t("Declared files")}</h2>
          <ul className="studio-architecture-findings">
            {files.map((file) => (
              <li key={file.path}>
                <code>{file.path}</code>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                  <Pill tone={file.change === "added" ? "ok" : "needs-po"}>{file.change === "added" ? t("New file") : t("Modified")}</Pill>
                  {file.layer && <span className="capitalize">{file.layer}</span>}
                  <code>{file.tasks.join(", ")}</code>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {links.length > 0 && (
        <section className="studio-architecture-inspector-section">
          <h2>{t("Dependencies")}</h2>
          <ul className="studio-architecture-findings">
            {links.map((edge) => (
              <li key={`${edge.from}:${edge.to}`} data-conflict={edge.conflicts.length > 0}>
                <code>{edge.from}</code>
                <code>→ {edge.to}</code>
                {edge.tasks.length > 0 && <span className="text-xs text-ink-2">{edge.tasks.join(", ")}</span>}
                {edge.conflicts.map((conflict) => (
                  <div className="studio-architecture-conflict" key={`${conflict.adr}:${conflict.rule}`}>
                    <div className="flex flex-wrap items-center gap-2"><TriangleAlert size={14} /><code>{conflict.rule}</code></div>
                    <p className="text-sm text-ink-2">{conflict.description}</p>
                    <Button size="sm" variant="outline" onClick={() => onAdr(conflict.adr)}>{t("Open {0}", conflict.adr)} <ArrowUpRight size={13} /></Button>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function AnalysisNotes({ preview }: { preview: ArchitecturePreview }) {
  if (!preview.unresolved.length && !preview.diagnostics.length && !preview.declaration_error) return null;
  return (
    <details className="studio-architecture-note" open={!!preview.declaration_error}>
      <summary>{preview.declaration_error ? t("Proposed diagram unavailable") : t("Analysis incomplete")}</summary>
      {preview.declaration_error && <p role="alert">{preview.declaration_error}</p>}
      {preview.diagnostics.map((note) => <p key={note}>{note}</p>)}
      <ul>{preview.unresolved.map((item, index) => <li key={index}><code>{item.file} → {item.import}</code></li>)}</ul>
    </details>
  );
}

export function ArchitectureScreen({ id, initialScenario, onClose, onAdr, onAttach }: {
  id: string;
  initialScenario?: string;
  onClose: () => void;
  onAdr: (id: string, scenario?: string) => void;
  onAttach: () => void;
}) {
  const [preview, setPreview] = useState<ArchitecturePreview>();
  const [mode, setMode] = useState<GraphView>("proposed");
  const [selectedScenario, setScenario] = useState(initialScenario ?? "");
  const [task, setTask] = useState("");
  const [error, setError] = useState("");
  const [attached, setAttached] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    architectureData.preview(id).then(
      (result) => { if (current) setPreview(result); },
      (failure: unknown) => { if (current) setError(String(failure)); },
    );
    return () => { current = false; };
  }, [id, revision]);

  const attach = async () => {
    setSaving(true);
    setError("");
    try {
      await architectureData.attach(id);
      setAttached(true);
      onAttach();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setSaving(false);
    }
  };

  const graphMode = preview?.proposed ? mode : "current";
  const graph = graphMode === "proposed" ? preview?.proposed : preview?.current;
  const scenario = preview?.scenarios.find((item) => item.title === selectedScenario);
  const tasks = task ? [task] : scenario?.tasks ?? [];

  return (
    <main className="studio-architecture" data-tour="architecture-preview">
      <Toolbar title={t("Architecture preview")} breadcrumb={id} description={t("Trace acceptance criteria to files, dependencies and accepted ADR rules.")}>
        <Button size="sm" variant="outline" onClick={onClose}><ArrowLeft size={14} /> {t("Back to SPEC")}</Button>
        <Button size="sm" variant="ghost" aria-label={t("Refresh analysis")} onClick={() => { setAttached(false); setRevision(revision + 1); }}><RefreshCw size={15} /></Button>
        {preview?.proposed && <Button size="sm" disabled={saving} onClick={() => void attach()}><Paperclip size={14} /> {t("Attach diagrams to spec")}</Button>}
      </Toolbar>
      <div className="studio-architecture-scroll">
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        {attached && <p role="status" className="text-sm text-ok">{t("Current and proposed diagrams saved to the SPEC.")}</p>}
        {!preview && !error && <p role="status" className="text-sm text-ink-2">{t("Analyzing the repository…")}</p>}
        {preview && !graph && (
          <section className="studio-architecture-empty">
            <FileCode2 size={22} />
            <h2>{t("Architecture analysis unavailable")}</h2>
            <p>{t("Open a single NestJS TypeScript application with layers under src/<feature>/<layer>/.")}</p>
          </section>
        )}
        {preview && graph && (
          <>
            <AnalysisNotes preview={preview} />
            <div className="studio-architecture-layout">
              <section className="studio-architecture-canvas" aria-label={t("File dependencies")}>
                <header>
                  <h2><GitCompare size={17} /> {t("File dependencies")}</h2>
                  {preview.proposed
                    ? <Segmented label={t("Architecture view")} value={graphMode} onChange={setMode} options={[["current", t("Current")], ["proposed", t("Proposed")]]} />
                    : <Pill tone="idle">{t("Current")}</Pill>}
                </header>
                <div className="studio-architecture-facts">
                  <Pill tone="idle">NestJS · TypeScript</Pill>
                  <Pill tone="idle">{t("Layered modular monolith")}</Pill>
                  <span>{t("{0} files · {1} dependencies", graph.files.length, graph.edges.length)}</span>
                </div>
                {!preview.proposed && !preview.declaration_error && <p className="text-sm text-ink-2">{t("No architecture changes declared")}</p>}
                <ArchitectureDiagram diagram={graph} tasks={tasks} />
              </section>
              <aside className="studio-architecture-inspector" aria-label={t("Architecture inspector")}>
                <section className="studio-architecture-inspector-section">
                  <h2>{t("Acceptance criteria")}</h2>
                  <label className="studio-architecture-field">
                    <span>{t("Scenario")}</span>
                    <select value={scenario?.title ?? ""} onChange={(event) => { setScenario(event.target.value); setTask(""); }}>
                      <option value="">{t("All scenarios")}</option>
                      {preview.scenarios.map((entry, index) => <option key={index} value={entry.title}>{entry.title}</option>)}
                    </select>
                  </label>
                  {scenario && (
                    <>
                      <div className="prose-doc studio-architecture-scenario"><Markdown>{scenario.body}</Markdown></div>
                      <p className="text-xs text-ink-2">{scenario.tasks.length ? t("Linked tasks: {0}", scenario.tasks.join(", ")) : t("No task linked")}</p>
                    </>
                  )}
                  <label className="studio-architecture-field">
                    <span>{t("Highlight task")}</span>
                    <select value={task} onChange={(event) => setTask(event.target.value)}>
                      <option value="">{scenario?.tasks.length ? t("Linked tasks: {0}", scenario.tasks.join(", ")) : t("All tasks")}</option>
                      {preview.tasks.map((entry) => <option key={entry.id} value={entry.id}>{entry.id} · {entry.title}</option>)}
                    </select>
                  </label>
                </section>
                <DependencyList diagram={graph} tasks={tasks} onAdr={(adr) => onAdr(adr, scenario?.title)} />
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
