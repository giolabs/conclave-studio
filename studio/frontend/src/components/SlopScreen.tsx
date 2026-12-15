import { GitBranch, Play, RefreshCw, WandSparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { slopData, type SlopReport, type SlopScope, type SlopStatus } from "../data/slop";
import { useApi } from "../lib/api";
import { openLink } from "../lib/backend";
import { t } from "../lib/i18n";
import { Segmented } from "./shared";
import { authorLabel, type LocatedFinding, ruleLabel, SlopInspector } from "./slop/SlopInspector";
import { ScoreHistory, SlopMetrics, SlopRanking } from "./slop/SlopSummary";

const install = "https://github.com/giolabs/sloplens#install";
type SeverityFilter = "all" | "error" | "warning";

function FixDraft({ finding, onClose }: { finding: LocatedFinding; onClose: () => void }) {
  const api = useApi();
  const [prompt, setPrompt] = useState(() => t(
    "Review SlopLens finding {0} at {1}. Verify it against the current code, fix it if applicable, and run the relevant tests.",
    finding.rule, JSON.stringify(`${finding.file}:${finding.line}:${finding.col}`),
  ));
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  async function send() {
    setSending(true);
    setError("");
    try {
      await api.runBot("tech_lead", prompt.trim());
      setResult(t("Sent to the Tech Lead. Follow the run in the bot’s conversation."));
    } catch (failure) {
      setError(String(failure));
    } finally {
      setSending(false);
    }
  }
  return <form className="studio-slop-panel studio-slop-draft" onSubmit={(event) => { event.preventDefault(); void send(); }}>
    <header><h2>{t("Fix with a bot")}</h2><Button type="button" size="icon-sm" variant="ghost" onClick={onClose} aria-label={t("Close")}><X size={16} /></Button></header>
    <label>{t("Message to the Tech Lead")}<textarea rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={sending || !!result} /></label>
    {result && <p role="status">{result}</p>}
    {error && <p role="alert" className="text-bad">{error}</p>}
    <Button size="sm" disabled={!prompt.trim() || sending || !!result}>{t("Send to the Tech Lead")}</Button>
  </form>;
}

function ReportContent({ report, selected, onSelect, filter, setFilter }: {
  report: SlopReport; selected?: LocatedFinding; onSelect: (finding: LocatedFinding) => void;
  filter: SeverityFilter; setFilter: (filter: SeverityFilter) => void;
}) {
  const findings: LocatedFinding[] = report.files.flatMap(({ file, findings }) =>
    findings.map((finding) => ({ ...finding, file, author: report.authors[file]?.[finding.line] })));
  const authors = new Map<string, number>();
  const ruleNames = new Map<string, string>();
  for (const finding of findings) {
    const author = authorLabel(finding.author);
    authors.set(author, (authors.get(author) ?? 0) + 1);
    ruleNames.set(finding.rule, ruleLabel(finding.name));
  }
  const shown = findings.filter((finding) => filter === "all" || finding.severity === filter)
    .sort((a, b) => a.severity.localeCompare(b.severity) || a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col);
  return <>
    <div className="studio-slop-rankings">
      <SlopRanking label={t("Top rules")} caption="SlopLens"
        items={Object.entries(report.summary.by_rule).map(([rule, count]) => ({ key: rule, code: rule, title: ruleNames.get(rule) ?? rule, count }))} />
      <SlopRanking label={t("Git authors")} caption="git blame"
        items={Array.from(authors, ([name, count]) => ({ key: name, title: name, count }))} />
    </div>
    <section className="studio-slop-panel studio-slop-findings" aria-label={t("Findings")}>
      <header><h2>{t("Findings")}</h2><code>{shown.length}</code>
        <select aria-label={t("Severity filter")} value={filter} onChange={(event) => setFilter(event.target.value as SeverityFilter)}>
          <option value="all">{t("All severities")}</option>
          <option value="error">{t("Errors")}</option>
          <option value="warning">{t("Warnings")}</option>
        </select>
      </header>
      {shown.length > 0 ? <ul>{shown.map((finding, index) => <li key={index}>
        <button type="button" data-testid="slop-finding" aria-pressed={selected?.file === finding.file && selected.line === finding.line && selected.col === finding.col && selected.rule === finding.rule}
          onClick={() => onSelect(finding)}>
          <i data-tone={finding.severity === "error" ? "bad" : "warn"} aria-label={finding.severity === "error" ? t("Error") : t("Warning")} />
          <code>{finding.rule}</code><span title={finding.message}>{finding.message}</span>
          <code title={finding.file}>{finding.file}:{finding.line}</code><span title={authorLabel(finding.author)}>{authorLabel(finding.author)}</span>
        </button>
      </li>)}</ul> : <p>{findings.length > 0 ? t("No findings match this filter.") : t("No findings in this scan.")}</p>}
    </section>
  </>;
}

export function SlopScreen({ repo }: { repo: string }) {
  const [status, setStatus] = useState<SlopStatus>();
  const [scope, setScope] = useState<SlopScope>("branch");
  const [fullHistory, setFullHistory] = useState(false);
  const [reports, setReports] = useState<Partial<Record<SlopScope, SlopReport>>>({});
  const [selection, setSelection] = useState<LocatedFinding>();
  const [fix, setFix] = useState<LocatedFinding>();
  const [filter, setFilter] = useState<SeverityFilter>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    slopData.status().then(
      (value) => { if (current) setStatus(value); },
      (error: unknown) => { if (current) setError(String(error)); },
    );
    return () => { current = false; };
  }, []);

  const currentScope = status && !status.base ? "repository" : scope;
  const report = reports[currentScope];
  const defaultFile = report?.files.find((file) => file.findings.some((finding) => finding.severity === "error"))
    ?? report?.files.find((file) => file.findings.length > 0);
  const defaultFinding = defaultFile?.findings.find((finding) => finding.severity === "error") ?? defaultFile?.findings[0];
  const selected = selection ?? (defaultFile && defaultFinding
    ? { ...defaultFinding, file: defaultFile.file, author: report?.authors[defaultFile.file]?.[defaultFinding.line] }
    : undefined);
  const runs = status?.history.filter((run) => run.scope === currentScope && run.branch === status.branch) ?? [];
  const canRun = !!status?.version && !busy;

  async function refresh() {
    setError("");
    try {
      setStatus(await slopData.status());
    } catch (failure) {
      setError(String(failure));
    }
  }

  async function run() {
    setBusy(true);
    setError("");
    try {
      const result = await slopData.scan(currentScope);
      setReports((before) => ({ ...before, [currentScope]: result }));
      setSelection(undefined);
      setFix(undefined);
      setFilter("all");
      await refresh();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  function changeView(value: SlopScope | "history") {
    setFullHistory(value === "history");
    if (value !== "history") {
      setScope(value);
      setSelection(undefined);
      setFix(undefined);
    }
  }

  return <main className="studio-slop" data-testid="slop-screen">
    <div className="studio-slop-scroll">
      <header className="studio-slop-header">
        <div>
          <p className="studio-slop-eyebrow">{repo} / {t("Code health")}</p>
          <h1>{t("AI Slop")}</h1>
          <div className="studio-slop-meta">
            {status?.branch && <code><GitBranch size={12} />{status.branch}</code>}
            {status?.version && <span>{status.version}</span>}
          </div>
        </div>
        <div className="studio-slop-actions">
          <Button size="sm" variant="outline" disabled={!canRun} onClick={() => void run()}>
            {busy ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}{t("Run SlopLens")}
          </Button>
          <Button size="sm" disabled={!selected || busy} onClick={() => setFix(selected)}><WandSparkles size={14} />{t("Fix with a bot")}</Button>
        </div>
      </header>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {!status && !error && <p role="status">{t("Checking SlopLens…")}</p>}
      {busy && <p role="status">{t("SlopLens is scanning this checkout…")}</p>}
      {(!status && error || status && !status.version) && <section className="studio-slop-panel studio-slop-empty">
        <h2>{t("SlopLens setup")}</h2>
        <p>{t("Install the SlopLens CLI to scan this local repository.")}</p>
        <div className="studio-slop-actions">
          <Button size="sm" variant="outline" onClick={() => openLink(install).catch((failure: unknown) => setError(String(failure)))}>{t("Installation instructions")}</Button>
          <Button size="sm" variant="outline" onClick={() => void refresh()}>{t("Check again")}</Button>
        </div>
      </section>}
      {status?.version && <>
        <div className="studio-slop-scopes">
          <Segmented<SlopScope | "history"> label={t("Scan scope")} value={fullHistory ? "history" : currentScope}
            options={[...(status.base ? [["branch", t("This branch")] as ["branch", string]] : []), ["repository", t("Repository")], ["history", t("Last 30 days")]]}
            onChange={(value) => { if (!busy) changeView(value); }} />
          <span>{currentScope === "branch" ? t("Tracked changes since {0}", status.base?.slice(0, 7) ?? "") : t("Current working tree")}</span>
        </div>
        <div className="studio-slop-layout" data-inspecting={!!selected}>
          <div className="studio-slop-primary">
            {report ? <SlopMetrics report={report} runs={runs} /> : <section className="studio-slop-panel studio-slop-empty">
              <h2>{t("Run a local scan")}</h2><p>{t("Run SlopLens to see the score and findings for this scope.")}</p>
            </section>}
            <ScoreHistory runs={runs} limit={report?.max_score} full={fullHistory} />
            {fix && <FixDraft key={`${fix.file}:${fix.line}:${fix.col}:${fix.rule}`} finding={fix} onClose={() => setFix(undefined)} />}
            {report && <ReportContent report={report} selected={selected} onSelect={setSelection} filter={filter} setFilter={setFilter} />}
          </div>
          {selected && <SlopInspector key={`${selected.file}:${selected.line}:${selected.col}:${selected.rule}`} finding={selected}
            onFix={() => setFix(selected)} />}
        </div>
      </>}
    </div>
  </main>;
}
