import { ArrowRight, Check, FileText, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ArchitecturePreview, Diagram, Layer } from "../../data/architecture";
import { plural, t } from "../../lib/i18n";
import { layerLabel } from "./FileGraph";

const layers: Layer[] = ["presentation", "application", "domain", "infrastructure"];
const layout = "src/<feature>/<layer>/";

function Evidence({ file, children }: { file: string; children: ReactNode }) {
  return <p className="studio-architecture-evidence"><FileText size={12} /><code>{file}</code><span>{children}</span></p>;
}

function Detected({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return <section className="studio-architecture-inspector studio-analysis-card">
    <span className="studio-architecture-kicker">{label}</span>
    <div className="studio-architecture-row"><h2>{title}</h2><span className="studio-architecture-tag" data-tone="ok"><Check size={12} />{t("Detected")}</span></div>
    {children}
  </section>;
}

function LayerTable({ graph, examples }: { graph: Diagram; examples: NonNullable<ArchitecturePreview["analysis"]>["imports"] }) {
  const files = new Map(graph.files.map((file) => [file.path, file.layer]));
  return <section className="studio-architecture-canvas studio-analysis-table">
    <header><div><h2>{t("Layers")}</h2><span>{t("Derived from {0}", layout)}</span></div><span>{t("Dependencies read from relative imports")}</span></header>
    <div className="studio-analysis-table-scroll">
      <table>
        <thead><tr><th scope="col">{t("Layer")}</th><th scope="col">{t("Folder")}</th><th scope="col">{t("Evidence · file and import")}</th></tr></thead>
        <tbody>{layers.map((layer) => {
          const sample = examples.find((item) => item.layer === layer);
          const file = graph.files.find((item) => item.layer === layer);
          const targets = [...new Set(graph.edges.filter(({ from }) => files.get(from) === layer).map(({ to }) => files.get(to)))]
            .filter((to): to is Layer | null => to !== undefined && to !== layer);
          return <tr key={layer}>
            <th scope="row"><strong>{layerLabel(layer)}</strong><span>{targets.length ? t("Imports {0}", targets.map(layerLabel).join(", ")) : file ? t("No observed imports outside this layer") : t("No files observed")}</span></th>
            <td><code>{`src/<feature>/${layer}/`}</code></td>
            <td>{(sample || file) && <code>{sample?.file ?? file?.path}</code>}
              {sample && <code className="studio-analysis-import" title={sample.target}>{sample.reference} → {sample.target}</code>}
              {!file && <span>—</span>}
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

export function RepositoryAnalysis({ repo, preview, analyzing, error, onAnalyze, onPreview, onSpec }: {
  repo?: string;
  preview: ArchitecturePreview;
  analyzing: boolean;
  error: string;
  onAnalyze: () => void;
  onPreview: () => void;
  onSpec: () => void;
}) {
  const { analysis, current, diagnostics, unresolved } = preview;
  const features = [...new Set(current?.files.filter(({ layer }) => layer).map(({ path }) => path.split("/").slice(0, 2).join("/") + "/"))].sort();
  const incomplete = diagnostics.length > 0 || unresolved.length > 0;
  return <main className="studio-architecture" data-testid="repository-analysis">
    <div className="studio-architecture-scroll">
      <header className="studio-architecture-title">
        <div>
          <p className="studio-architecture-kicker">{repo && <>{repo} / </>}{t("Documents")} / {t("Architecture preview")}</p>
          <h1>{t("Repository architecture")}</h1>
          <div className="studio-architecture-meta">
            <span className="studio-architecture-tag" data-tone={current && !incomplete && !error ? "ok" : "rule"}>
              {current && !incomplete && !error ? <Check size={12} /> : <TriangleAlert size={12} />}
              {!current ? t("Unsupported repository") : incomplete || error ? t("Analysis incomplete") : t("Analysis complete")}
            </span>
            <span>{t("What Studio detected in this repository and the evidence it used.")}</span>
          </div>
        </div>
        <div className="studio-architecture-actions">
          <Button variant="outline" size="sm" disabled={analyzing} onClick={onAnalyze}><RefreshCw className={analyzing ? "animate-spin" : undefined} size={14} />{t("Analyze again")}</Button>
          {current ? <Button size="sm" className="studio-analysis-open" onClick={onPreview}>{t("Open preview")}<ArrowRight size={14} /></Button> :
            <Button size="sm" variant="outline" onClick={onSpec}>{t("Open SPEC")}</Button>}
        </div>
      </header>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {analyzing && <p role="status">{t("Analyzing the repository…")}</p>}
      {current && analysis ? <>
        <div className="studio-analysis-summary">
          <Detected label={t("Stack")} title="NestJS · TypeScript">
            {analysis.nest_dependency && <Evidence file="package.json">{t("@nestjs/core in {0}", analysis.nest_dependency)}</Evidence>}
            {analysis.typescript_config && <Evidence file="tsconfig.json">{analysis.typescript_strict ? t("TypeScript project · strict mode") : t("TypeScript configuration")}</Evidence>}
          </Detected>
          <Detected label={t("Architecture style")} title={t("Layered modular monolith")}>
            <Evidence file={layout}>{features.join(", ")}</Evidence>
            {analysis.nest_config && <Evidence file="nest-cli.json">{t("Single application configuration")}</Evidence>}
          </Detected>
        </div>
        <div className="studio-architecture-layout studio-analysis-layout">
          <LayerTable graph={current} examples={analysis.imports} />
          <aside className="studio-architecture-inspector studio-analysis-aside">
            <section className="studio-architecture-inspector-section">
              <h2>{t("How this was read")}</h2>
              <p>{t("Studio reads layer names from folders and resolves static relative imports and re-exports between TypeScript files.")}</p>
            </section>
            <section className="studio-architecture-inspector-section">
              <h3 className="studio-architecture-kicker">{t("Scope")}</h3>
              <dl className="studio-architecture-origin">
                <dt>{t("Branch")}</dt><dd><code>{preview.branch ?? "—"}</code></dd>
                <dt>{t("Features")}</dt><dd><code>{features.join(", ")}</code></dd>
                <dt>{t("Layout")}</dt><dd><code>{layout}</code></dd>
                <dt>{t("Unresolved")}</dt><dd data-tone={unresolved.length ? "rule" : "ok"}>{plural(unresolved.length, "{0} reference", "{0} references")}</dd>
              </dl>
            </section>
            <section className="studio-architecture-inspector-section">
              <h3 className="studio-architecture-kicker">{t("Where it is used")}</h3>
              <p>{t("Current uses observed imports. Proposed adds the changes declared per task in the SPEC.")}</p>
            </section>
            <section className="studio-architecture-inspector-section">
              <h3 className="studio-architecture-kicker">{t("Rules checked against it")}</h3>
              {analysis.rules.length > 0 ? analysis.rules.map((rule) => <div key={`${rule.adr}:${rule.rule}`} className="studio-analysis-policy">
                <div className="studio-architecture-row">
                  <div><code className="studio-architecture-tag" data-tone="rule">{rule.adr}</code> <code className="studio-architecture-tag">{rule.rule}</code></div>
                  <span className="studio-architecture-tag" data-tone="ok">{t("Accepted")}</span>
                </div>
                <p>{rule.description}</p>
              </div>) : <p>{t("No accepted architecture rules found.")}</p>}
            </section>
          </aside>
        </div>
        {incomplete && <details className="studio-architecture-note">
          <summary>{t("Analysis diagnostics")}</summary>
          {diagnostics.map((item, index) => <p key={index}>{item}</p>)}
          {unresolved.map((item, index) => <code key={index}>{item.file} → {item.import}</code>)}
        </details>}
      </> : <section className="studio-architecture-note">
        <h2>{t("Architecture analysis unavailable")}</h2>
        <p>{t("Open a single NestJS TypeScript application with layers under src/<feature>/<layer>/.")}</p>
      </section>}
    </div>
  </main>;
}
