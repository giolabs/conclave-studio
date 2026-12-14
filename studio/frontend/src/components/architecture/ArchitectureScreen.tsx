import { ArrowRight, ArrowUpRight, FileText, GitCompare, Layers3, ListChecks, ListFilter, Paperclip, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { architectureData, type ArchitectureEdge, type ArchitecturePreview, type Diagram } from "../../data/architecture";
import { t } from "../../lib/i18n";
import type { DocumentView } from "../../lib/types";
import { Segmented } from "../shared";
import { ArchitectureReview } from "./ArchitectureReview";
import { ArchitectureDiagram } from "./Diagram";
import { FileGraph, fileName, layerLabel } from "./FileGraph";

type GraphView = "current" | "proposed";

function changeName(change: Diagram["files"][number]["change"]) {
  return change === "added" ? t("New") : t("Modified");
}

function ConflictInspector({ edge, onAdr, onClose }: { edge: ArchitectureEdge; onAdr: (id: string) => void; onClose: () => void }) {
  return (
    <section className="studio-architecture-inspector-section">
      <div className="studio-architecture-row">
        <span className="studio-architecture-tag" data-tone="conflict"><TriangleAlert size={12} />{t("Rule conflict")}</span>
        <button type="button" className="studio-architecture-icon" onClick={onClose} aria-label={t("Close conflict")}><X size={14} /></button>
      </div>
      <dl className="studio-architecture-origin">
        <dt>{t("Origin")}</dt><dd><code>{edge.from}</code></dd>
        <dt>{t("Destination")}</dt><dd><code>{edge.to}</code></dd>
        {edge.tasks.length > 0 && <><dt>{t("Declared by")}</dt><dd><code>{edge.tasks.join(", ")}</code></dd></>}
      </dl>
      {edge.conflicts.map((conflict) => <div className="studio-architecture-inspector-card" data-tone="rule" key={`${conflict.adr}:${conflict.rule}`}>
        <div className="studio-architecture-row">
          <strong className="font-mono">{conflict.adr}</strong><span className="studio-architecture-tag" data-tone="ok">{t("Accepted")}</span>
        </div>
        <code>{conflict.rule}</code><p>{conflict.description}</p>
        <Button size="sm" variant="outline" onClick={() => onAdr(conflict.adr)}><ArrowUpRight size={13} />{t("Open {0}", conflict.adr)}</Button>
      </div>)}
      <div className="studio-architecture-inspector-card" data-tone="conflict">
        <strong>{t("Proposed plan")}</strong>
        <p>{t("Read from the SPEC declaration. No code was run.")}</p>
      </div>
    </section>
  );
}

function ScenarioDetails({ body }: { body: string }) {
  const steps = body.trim().split("\n").filter((line) => line.trim())
    .map((line) => /^\s*[-*]\s+\*\*(GIVEN|WHEN|THEN|AND)\*\*\s+(.+)$/i.exec(line));
  if (!steps.length || steps.some((step) => !step)) {
    return <div className="prose-doc studio-architecture-scenario"><Markdown>{body}</Markdown></div>;
  }
  return <dl className="studio-architecture-scenario studio-architecture-steps">
    {steps.map((step, index) => step && <div key={index}>
      <dt>{step[1].toLowerCase()}</dt><dd className="prose-doc"><Markdown>{step[2]}</Markdown></dd>
    </div>)}
  </dl>;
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

export function ArchitectureScreen({ doc, repo, initialScenario, canRequestChanges, onClose, onAdr, onAttach }: {
  doc: DocumentView;
  repo?: string;
  initialScenario?: string;
  canRequestChanges: boolean;
  onClose: () => void;
  onAdr: (id: string, scenario?: string) => void;
  onAttach: () => void;
}) {
  const { id } = doc;
  const [preview, setPreview] = useState<ArchitecturePreview>();
  const [mode, setMode] = useState<GraphView>("proposed");
  const [selectedScenario, setScenario] = useState(initialScenario ?? "");
  const [task, setTask] = useState("");
  const [selectedEdge, setSelectedEdge] = useState<ArchitectureEdge>();
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [repository, setRepository] = useState(false);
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
  const matches = (owners: string[]) => !tasks.length || owners.some((owner) => tasks.includes(owner));
  const files = graph?.files.filter((file) => file.change !== "current" && matches(file.tasks)) ?? [];
  const dependencies = graph?.edges.filter((edge) => matches(edge.tasks) && (edge.conflicts.length || edge.tasks.length)) ?? [];
  const conflicts = dependencies.filter((edge) => edge.conflicts.length > 0);
  const hasProposedConflicts = preview?.proposed?.edges.some((edge) => edge.tasks.length > 0 && edge.conflicts.length > 0);
  const conflictCount = conflicts.reduce((count, edge) => count + edge.conflicts.length, 0);
  const conflict = selectedEdge && conflicts.find((edge) => edge.from === selectedEdge.from && edge.to === selectedEdge.to);
  const conflictLabel = conflictCount === 1 ? t("1 rule conflict") : t("{0} rule conflicts", conflictCount);
  const declaredTasks = [...new Set([...files, ...dependencies].flatMap((entry) => entry.tasks))];
  const taskTitle = task ? preview?.tasks.find((item) => item.id === task)?.title : "";

  return (
    <main className="studio-architecture" data-tour="architecture-preview">
      <div className="studio-architecture-scroll">
        <header className="studio-architecture-title">
          <div>
            <p className="studio-architecture-kicker">{repo && <>{repo} / </>}{t("Documents")} / {id} / {t("Architecture preview")}</p>
            <h1>{t("Architecture preview")}</h1>
            <div className="studio-architecture-meta">
              <code className="studio-architecture-tag" data-tone="proposed">{id}</code>
              <span>{doc.title || id}</span>
              {graph && <span className="studio-architecture-tag" data-tone="rule">{graphMode === "proposed" ? t("Proposed") : t("Current")}</span>}
              {doc.version && <code>v{doc.version}</code>}
            </div>
          </div>
          <div className="studio-architecture-actions">
            {preview && <Button size="sm" variant="outline" aria-expanded={repository} onClick={() => setRepository(!repository)}><Layers3 size={14} />{t("Repository architecture")}</Button>}
            <Button size="sm" variant="outline" onClick={onClose}><FileText size={14} />{t("Open {0}", id)}</Button>
          </div>
        </header>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        {attached && <p role="status" className="text-sm text-ok">{t("Current and proposed diagrams saved to the SPEC.")}</p>}
        {!preview && !error && <p role="status" className="text-sm text-ink-2">{t("Analyzing the repository…")}</p>}
        {preview && <>
          {repository && <section className="studio-architecture-note">
            <h2>{t("Repository architecture")}</h2>
            {preview.current ? <p>NestJS · TypeScript · {t("Layered modular monolith")}</p> : <p>{t("Open a single NestJS TypeScript application with layers under src/<feature>/<layer>/.")}</p>}
            <Button size="sm" variant="outline" onClick={() => { setAttached(false); setRevision(revision + 1); }}><RefreshCw size={14} />{t("Refresh analysis")}</Button>
          </section>}
          <AnalysisNotes preview={preview} />
          {!graph && <section className="studio-architecture-note">
            <h2>{t("Architecture analysis unavailable")}</h2>
            <p>{t("Open a single NestJS TypeScript application with layers under src/<feature>/<layer>/.")}</p>
          </section>}
        </>}
        {preview && graph && <>
          <div className="studio-architecture-controls">
            {preview.proposed && <Segmented label={t("Architecture view")} value={graphMode} onChange={(value) => { setMode(value); setSelectedEdge(undefined); }} options={[["current", t("Current")], ["proposed", t("Proposed")]]} />}
            {preview.scenarios.length > 0 && <label className="studio-architecture-filter" data-selected={!!scenario}>
              <ListChecks size={14} /><span>{t("Scenario")}</span>
              <select aria-label={t("Scenario")} value={scenario?.title ?? ""} onChange={(event) => { setScenario(event.target.value); setTask(""); setSelectedEdge(undefined); }}>
                <option value="">{t("All scenarios")}</option>
                {preview.scenarios.map((entry) => <option key={entry.title} value={entry.title}>{entry.title}</option>)}
              </select>
            </label>}
            {preview.tasks.length > 0 && <label className="studio-architecture-filter">
              <ListFilter size={14} /><span>{t("Task")}</span>
              <select aria-label={t("Highlight task")} value={task} onChange={(event) => { setTask(event.target.value); setSelectedEdge(undefined); }}>
                <option value="">{scenario?.tasks.length ? t("Linked tasks: {0}", scenario.tasks.join(", ")) : t("All tasks")}</option>
                {preview.tasks.map((entry) => <option key={entry.id} value={entry.id}>{entry.id} · {entry.title}</option>)}
              </select>
            </label>}
            {conflictCount > 0 && <button type="button" className="studio-architecture-tag studio-architecture-conflict-button" data-tone="conflict"
              onClick={() => setSelectedEdge(conflicts[0])}><TriangleAlert size={12} />{conflictLabel}</button>}
            {graphMode === "proposed" && !hasProposedConflicts && <span className="studio-architecture-tag studio-architecture-conflict-button" data-tone="ok">{t("No proposed rule conflicts")}</span>}
          </div>
          <div className="studio-architecture-layout">
            <div className="studio-architecture-primary">
              <section className="studio-architecture-canvas" aria-label={t("File dependencies")}>
                <header>
                  <div><h2>{t("File dependencies")}</h2><span>{graphMode === "proposed" ? t("Proposed · declared in {0}", id) : t("Current · observed in repository")}</span></div>
                  <ul className="studio-architecture-key">
                    <li data-type="observed">{t("Observed")}</li>
                    <li data-type="proposed">{t("Proposed")}</li>
                    <li data-type="conflict">{t("Rule conflict")}</li>
                  </ul>
                </header>
                <FileGraph graph={graph} layout={preview.proposed ?? graph} tasks={graphMode === "proposed" ? tasks : []} selectedEdge={conflict} onConflict={setSelectedEdge} />
              </section>
              {!conflict && (scenario ? <section className="studio-architecture-detail">
                <header><h2><ListChecks size={15} />{scenario.title}</h2><span>{t("Acceptance criterion")}</span></header>
                <ScenarioDetails body={scenario.body} />
                <footer>{scenario.tasks.length ? t("Linked tasks: {0}", scenario.tasks.join(", ")) : t("No task linked")}</footer>
              </section> : <section className="studio-architecture-detail">
                <header><h2>{declaredTasks.length === 1 ? t("Declared by {0}", declaredTasks[0]) : t("Declared changes")}</h2><span>{taskTitle || t("Hypothetical until the code exists")}</span></header>
                {files.length === 0 && dependencies.length === 0 && <p>{t("No architecture changes declared")}</p>}
                <ul className="studio-architecture-change-list">
                  {files.map((file) => <li key={file.path}>
                    <span className="studio-architecture-tag" data-tone="proposed">{changeName(file.change)}</span>
                    <code>{file.path}</code><span>{layerLabel(file.layer)}</span><code>{file.tasks.join(", ")}</code>
                  </li>)}
                  {dependencies.map((edge) => <li key={`${edge.from}:${edge.to}`} data-tone={edge.conflicts.length ? "conflict" : undefined}>
                    <span className="studio-architecture-tag" data-tone={edge.conflicts.length ? "conflict" : "proposed"}>{t("New dependency")}</span>
                    <code>{fileName(edge.from)} → {fileName(edge.to)}</code>
                    {edge.conflicts.length > 0 && <button type="button" className="studio-architecture-tag" data-tone="rule" onClick={() => setSelectedEdge(edge)}>{edge.conflicts.map(({ rule }) => rule).join(", ")}</button>}
                    <code>{edge.tasks.join(", ")}</code>
                  </li>)}
                </ul>
              </section>)}
              {graphMode === "proposed" && (conflict
                ? <ArchitectureReview key={JSON.stringify([conflict.from, conflict.to])} doc={doc} edge={conflict}
                    canRequestChanges={canRequestChanges} onOpenRevision={(adr) => onAdr(adr, scenario?.title)} />
                : !hasProposedConflicts && doc.status === "draft" &&
                  <ArchitectureReview doc={doc} canRequestChanges={canRequestChanges} onOpenRevision={(adr) => onAdr(adr, scenario?.title)} />)}
            </div>
            <aside className="studio-architecture-inspector" aria-label={t("Architecture inspector")}>
              {conflict ? <ConflictInspector edge={conflict} onClose={() => setSelectedEdge(undefined)} onAdr={(adr) => onAdr(adr, scenario?.title)} /> : scenario ?
                <section className="studio-architecture-inspector-section">
                  <h2>{t("Files in this scenario")}</h2>
                  <p>{scenario.tasks.length ? t("Linked tasks: {0}", scenario.tasks.join(", ")) : t("No task linked")}</p>
                  {files.map((file) => <div key={file.path} className="studio-architecture-inspector-card" data-tone="proposed">
                    <div className="studio-architecture-row"><span className="studio-architecture-tag" data-tone="proposed">{changeName(file.change)}</span><code>{file.tasks.join(", ")}</code></div>
                    <code>{file.path}</code><p>{layerLabel(file.layer)}</p>
                  </div>)}
                  {dependencies.length > 0 && <h3 className="studio-architecture-kicker">{t("Dependencies")}</h3>}
                  {dependencies.map((edge) => <div key={`${edge.from}:${edge.to}`} className="studio-architecture-inspector-card" data-tone={edge.conflicts.length ? "conflict" : undefined}>
                    <div className="studio-architecture-row">
                      <span className="studio-architecture-tag" data-tone={edge.conflicts.length ? "conflict" : "proposed"}>{edge.conflicts.length ? t("Rule conflict") : t("New dependency")}</span>
                      {edge.conflicts.length > 0 && <button type="button" className="studio-architecture-tag" data-tone="rule" onClick={() => setSelectedEdge(edge)}>{edge.conflicts.map(({ rule }) => rule).join(", ")}</button>}
                    </div>
                    <code>{fileName(edge.from)} → {fileName(edge.to)}</code>
                  </div>)}
                </section> : <section className="studio-architecture-inspector-section">
                  <h3 className="studio-architecture-kicker">{t("What exists today")}</h3>
                  <div className="studio-architecture-inspector-card studio-architecture-facts"><strong>{t("{0} files · {1} dependencies", preview.current?.files.length ?? 0, preview.current?.edges.length ?? 0)}</strong>
                    <p>{t("Observed in the repository.")}</p></div>
                  {graphMode === "proposed" && <><h3 className="studio-architecture-kicker">{t("What {0} proposes", id)}</h3>
                    <div className="studio-architecture-inspector-card"><strong>{t("{0} modified · {1} new · {2} dependencies", files.filter((file) => file.change === "modified").length, files.filter((file) => file.change === "added").length, dependencies.length)}</strong>
                      <p>{t("Declared in Architecture changes.")}</p></div></>}
                  {conflictCount > 0 && <><h3 className="studio-architecture-kicker">{t("What needs review")}</h3>
                    <div className="studio-architecture-inspector-card" data-tone="conflict"><strong>{conflictLabel}</strong><p>{conflicts[0].conflicts[0].description}</p><Button size="sm" variant="outline" onClick={() => setSelectedEdge(conflicts[0])}>{t("Review conflict")}<ArrowRight size={13} /></Button></div></>}
                </section>}
              {!conflict && <div className="studio-architecture-inspector-footer">
                {scenario && conflictCount > 0 && <Button size="sm" variant="outline" onClick={() => setSelectedEdge(conflicts[0])}>{t("Review conflict")}<ArrowRight size={13} /></Button>}
                {!scenario && <><h3 className="studio-architecture-kicker">{t("Reading the diagram")}</h3><p>{t("Arrows point from the importing file to the file it imports.")}</p></>}
              </div>}
            </aside>
          </div>
          <div className="studio-architecture-tools">
            <details className="studio-architecture-note studio-architecture-mermaid" onToggle={(event) => setMermaidOpen(event.currentTarget.open)}>
              <summary><GitCompare size={14} />Mermaid</summary>
              {mermaidOpen && <ArchitectureDiagram diagram={graph} tasks={tasks} />}
            </details>
            {preview.proposed && <Button size="sm" variant="outline" className="self-start" disabled={saving} onClick={() => void attach()}><Paperclip size={14} />{t("Attach diagrams to spec")}</Button>}
          </div>
        </>}
      </div>
    </main>
  );
}
