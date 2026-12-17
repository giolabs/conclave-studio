import { statusName } from "../lib/format";
import type { HistoryEntry } from "../lib/history";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { graphiteEnabled } from "./graphite/TitleBar";
import { ACCEPTABLE_FROM, useApi } from "../lib/api";
import type { DocumentView } from "../lib/types";
import type { Bots } from "../lib/bots";
import { AskBot, authorOf } from "./AskBot";
import { DecisionBar, ImpactPanel, VerifyPanel } from "./Decide";
import { Toolbar } from "./Toolbar";
import { ArchitectureScreen } from "./architecture/ArchitectureScreen";
import { Pill, Segmented } from "./shared";
import { plural, t } from "../lib/i18n";

type Mode = "rendered" | "source" | "diff";

function Steps({ doc }: { doc: DocumentView }) {
  return (
    <ol aria-label={t("Status")} className="flex items-center gap-1.5 text-2xs">
      {doc.steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5 capitalize">
          {i > 0 && <ChevronRight size={11} className="text-ink-3" />}
          {s === doc.status ? <Pill tone={ACCEPTABLE_FROM[doc.kind ?? ""] === s ? "needs-po" : s === "accepted" ? "ok" : "idle"}>{statusName(s)}</Pill> : <span className="text-ink-3">{statusName(s)}</span>}
        </li>
      ))}
    </ol>
  );
}

function slug(heading: string): string {
  return `h-${heading.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

/** The document's second-level headings, as the "On this page" list. */
function Outline({ body }: { body: string }) {
  const headings = [...body.matchAll(/^## +(.+)$/gm)].map((m) => m[1].trim());
  if (headings.length === 0) return null;
  return (
    <nav aria-label={t("On this page")} className="flex flex-col gap-2">
      <h3 className="text-2xs font-semibold text-ink-3">{t("On this page")}</h3>
      {headings.map((h) => (
        <button key={h} onClick={() => document.getElementById(slug(h))?.scrollIntoView({ block: "start" })} className="truncate text-left text-xs text-ink-2 hover:text-ink">
          {h}
        </button>
      ))}
    </nav>
  );
}

function Diff({ text }: { text: string }) {
  if (!text.trim()) return <p className="text-xs text-ink-3">{t("No changes since that version.")}</p>;
  return (
    <pre className="overflow-x-auto rounded-xl bg-subtle p-3 font-mono text-xs leading-5">
      {text.split("\n").map((l, i) => (
        <div key={i} className={l.startsWith("+") && !l.startsWith("+++") ? "text-ok" : l.startsWith("-") && !l.startsWith("---") ? "text-bad" : "text-ink-2"}>
          {l || " "}
        </div>
      ))}
    </pre>
  );
}

function DocumentHeading({ children }: { children?: ReactNode }) {
  return <h2 tabIndex={-1} id={slug(String(children))}>{children}</h2>;
}

function Body({ doc, mode, diff, onArchitecture, taskLine }: { taskLine?: number; doc: DocumentView; mode: Mode; diff: string | null; onArchitecture?: (scenario?: string) => void }) {
  if (mode === "source") return <pre className="font-mono text-xs leading-5 whitespace-pre-wrap text-ink">{doc.source}</pre>;
  if (mode === "diff") return diff === null ? <p className="text-xs text-ink-3">{t("Loading diff…")}</p> : <Diff text={diff} />;
  // react-markdown renders no raw HTML, so a document can't inject script into the webview.
  return (
    <div className="prose-doc">
      <Markdown remarkPlugins={[remarkGfm]} components={{
        h2: DocumentHeading,
        li: ({ node, children, className }) => node?.position?.start.line === taskLine && taskLine !== undefined
          ? <li id="spec-task-focus" tabIndex={-1} className="scroll-mt-3 rounded-md bg-needs-po-soft outline outline-needs-po">{children}</li>
          : <li className={className}>{children}</li>,
        h4: ({ node, children }) => {
          const line = node?.position?.start.line;
          const scenario = line ? doc.body.split("\n")[line - 1]?.match(/^#### Scenario: (.+)$/)?.[1].trim() : undefined;
          return (
            <h4>
              {children}
              {scenario && onArchitecture && <button className="studio-architecture-scenario-action" onClick={() => onArchitecture(scenario)}>{t("View architecture")}</button>}
            </h4>
          );
        },
      }}>{doc.body}</Markdown>
    </div>
  );
}

/** The numbered Markdown item in the SPEC’s Tasks section. */
function taskSourceLine(body: string, task: number): number | undefined {
  let inTasks = false;
  let fence: string | undefined;
  for (const [index, line] of body.split("\n").entries()) {
    const marker = line.trim().match(/^(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker[1];
      continue;
    }
    if (line.startsWith("## ")) inTasks = /^## Tasks\s*$/i.test(line);
    if (inTasks && new RegExp(`^\\s*${task}\\. `).test(line)) return index + 1;
  }
  return undefined;
}

interface DocumentProps {
  task?: number;
  focusReady?: boolean;
  id: string;
  bots?: Bots;
  history?: HistoryEntry[];
  onSprints?: () => void;
  repo?: string;
  canRequestArchitectureChanges?: boolean;
  architecture?: { scenario?: string };
  onArchitecture?: (scenario?: string) => void;
  onCloseArchitecture?: () => void;
  onArchitectureAdr?: (adr: string, scenario?: string) => void;
  onReturnToArchitecture?: () => void;
}

export function DocumentScreen({
  id, task, focusReady = true, bots = {}, history = [], onSprints, repo, architecture, canRequestArchitectureChanges, onArchitecture, onCloseArchitecture, onArchitectureAdr, onReturnToArchitecture,
}: DocumentProps) {
  const api = useApi();
  const [doc, setDoc] = useState<DocumentView | null>(null);
  const [mode, setMode] = useState<Mode>("rendered");
  const [jumpToDeclaration, setJumpToDeclaration] = useState(false);
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.document(id).then(setDoc, (e: unknown) => setError(String(e)));
  }, [api, id]);
  useEffect(load, [load]);
  const base = doc?.versions[0];
  useEffect(() => {
    if (mode !== "diff" || !doc || !base) return;
    setDiff(null);
    api.diff(doc.path, base.commit).then(setDiff, (e: unknown) => setError(String(e)));
  }, [api, mode, doc, base]);

  useEffect(() => {
    if (!jumpToDeclaration || architecture || !doc) return;
    const heading = document.getElementById(slug("Architecture changes"));
    heading?.scrollIntoView({ block: "start" });
    heading?.focus({ preventScroll: true });
    setJumpToDeclaration(false);
  }, [architecture, doc, jumpToDeclaration]);

  const taskLine = task !== undefined && doc?.kind === "spec" ? taskSourceLine(doc.body, task) : undefined;
  useEffect(() => {
    if (!focusReady || task === undefined || !doc || mode !== "rendered" || architecture) return;
    const item = document.getElementById("spec-task-focus") ?? document.getElementById(slug("Tasks"));
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({ block: "nearest" });
  }, [architecture, doc, focusReady, mode, task]);

  if (error) return <p role="alert" className="p-6 text-xs text-bad">{error}</p>;
  if (!doc) return null;
  if (architecture && doc.kind === "spec" && onCloseArchitecture && onArchitectureAdr) {
    return <ArchitectureScreen
      key={id}
      doc={doc}
      repo={repo}
      initialScenario={architecture.scenario}
      canRequestChanges={canRequestArchitectureChanges ?? false}
      onClose={onCloseArchitecture}
      onAdr={onArchitectureAdr}
      onDocumentRefresh={load}
      onDeclaration={() => {
        setMode("rendered");
        setJumpToDeclaration(true);
        load();
        onCloseArchitecture();
      }}
    />;
  }
  const preview = doc.kind === "spec" ? onArchitecture : undefined;
  const sprintDetail = doc.kind === "sprint" && graphiteEnabled();
  const acceptable = doc.owner === null && ACCEPTABLE_FROM[doc.kind ?? ""] === doc.status;
  const blockedBy = doc.errors[0] ?? (doc.grey_zones > 0 ? t("{0} grey zone(s) left: answer them in the Decision inbox first.", doc.grey_zones) : null);
  const modes: [Mode, string][] = [["rendered", t("Rendered")], ["source", t("Source")]];
  if (base) modes.push(["diff", t("Diff vs {0}", base.commit)]);
  return (
    <main data-tour="document" className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={sprintDetail ? doc.title || doc.id : doc.id} breadcrumb={doc.path} description={sprintDetail ? t("Sprint details") : undefined}>
        {sprintDetail && onSprints && <Button variant="outline" size="sm" onClick={onSprints}>{t("Back to sprints")}</Button>}
        {preview && <Button variant="outline" size="sm" onClick={() => preview()}>{t("Architecture preview")}</Button>}
        {onReturnToArchitecture && <Button variant="outline" size="sm" onClick={onReturnToArchitecture}>{t("Back to architecture")}</Button>}
        <Segmented label={t("View")} value={mode} onChange={setMode} options={modes} />
      </Toolbar>
      <div className="flex h-11 shrink-0 items-center gap-3.5 border-b border-line px-6 text-xs">
        <Steps doc={doc} />
        {doc.version && <span className="font-mono text-2xs font-semibold">v{doc.version}</span>}
        {base && <span className="text-ink-3">{t("Last commit")}{" "}{base.date}</span>}
        <span className="flex-1" />
        {doc.grey_zones > 0 && <Pill tone="needs-po">{plural(doc.grey_zones, "{0} grey zone", "{0} grey zones")}</Pill>}
      </div>
      {doc.owner && (
        <p role="note" className="border-b border-line bg-subtle px-6 py-2 text-xs text-ink-2">
          {doc.owner === "scrum"
            ? t("The Scrum Conclave plugin owns this document: Studio shows it read-only. Studio offers to convert the plugin's documents when the project opens.")
            : t("This file is not a conclave document: Studio shows it read-only.")}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 gap-8 overflow-y-auto px-6 py-[22px]">
          <article className="max-w-[720px] min-w-0 flex-1">
            <Body doc={doc} taskLine={taskLine} mode={mode} diff={diff} onArchitecture={preview} />
          </article>
          <aside className="sticky top-0 flex w-[200px] shrink-0 flex-col gap-[18px] self-start">
            {mode === "rendered" && <Outline body={doc.body} />}
            <ImpactPanel impact={doc.impact} />
            <VerifyPanel id={doc.id} commands={doc.verify} />
          </aside>
        </div>
        <AskBot doc={doc} live={bots[authorOf(doc)]} history={history} />
      </div>
      {acceptable && <DecisionBar id={doc.id} canAccept={blockedBy === null} blockedBy={blockedBy} pending={0} onDone={load} />}
    </main>
  );
}
