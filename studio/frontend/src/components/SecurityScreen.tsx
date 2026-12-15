import { FileCode2, FileText, GitBranch, RefreshCw, ShieldCheck, Upload, Wrench, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { securityData, type SecurityFinding, type SecurityReport, type SecurityScope, type SecurityWorkspace, type Severity, type Verdict } from "../data/security";
import { t } from "../lib/i18n";
import { Segmented } from "./shared";

const severities: Severity[] = ["critical", "high", "medium", "low"];

function severityLabel(severity: Severity) {
  switch (severity) {
    case "critical": return t("Critical");
    case "high": return t("High");
    case "medium": return t("Medium");
    case "low": return t("Low");
  }
}

function verdictLabel(verdict: Verdict) {
  switch (verdict) {
    case "confirmed": return t("Confirmed");
    case "needs_review": return t("Needs review");
    case "refuted": return t("Refuted");
    case "unchecked": return t("Unchecked");
  }
}

function SeverityTag({ severity }: { severity: Severity }) {
  return <span className="studio-security-tag" data-severity={severity}>{severityLabel(severity)}</span>;
}

function SecurityInspector({ finding, onPrepare }: { finding: SecurityFinding; onPrepare: () => void }) {
  return <aside className="studio-slop-panel studio-slop-inspector studio-security-inspector" aria-label={t("Finding details")} data-testid="security-inspector">
    <header>{finding.id && <code>{finding.id}</code>}<SeverityTag severity={finding.severity} /><span className="studio-security-tag">{verdictLabel(finding.verdict)}</span></header>
    <h2>{finding.title}</h2>
    <div className="studio-security-evidence"><FileCode2 size={13} /><code>{finding.file}:{finding.line}</code></div>
    {finding.missing_control && <><h3>{t("Missing control")}</h3><p>{finding.missing_control}</p></>}
    {finding.impact && <><h3>{t("Impact")}</h3><p>{finding.impact}</p></>}
    {finding.fix && <><h3>{t("Suggested fix")}</h3><p>{finding.fix}</p></>}
    {finding.verdict !== "refuted" && <Button size="sm" variant="outline" className="studio-security-prepare" onClick={onPrepare}><Wrench size={13} />{t("Prepare remediation")}</Button>}
  </aside>;
}

function SecurityRemediation({ finding, onClose }: { finding: SecurityFinding; onClose: () => void }) {
  const [draft, setDraft] = useState(() => [finding.title, `${finding.file}:${finding.line}`, verdictLabel(finding.verdict), finding.fix].filter(Boolean).join("\n\n"));
  const [status, setStatus] = useState("");
  return <section className="studio-slop-panel studio-slop-draft">
    <header><h2>{t("Remediation draft")}</h2><Button type="button" variant="ghost" size="icon-sm" aria-label={t("Close")} onClick={onClose}><X size={15} /></Button></header>
    <label>{t("Summary for the team")}<textarea value={draft} rows={5} onChange={(event) => { setDraft(event.target.value); setStatus(""); }} /></label>
    <Button size="sm" variant="outline" disabled={!draft.trim()} onClick={() => {
      navigator.clipboard.writeText(draft).then(() => setStatus(t("Copied to clipboard.")), () => setStatus(t("Select the text to copy it manually.")));
    }}>{t("Copy summary")}</Button>
    {status && <p role="status">{status}</p>}
  </section>;
}

function SecurityFindings({ report, selected, onSelect }: { report: SecurityReport; selected: number; onSelect: (index: number) => void }) {
  return <>
    <div className="studio-slop-metrics">
      {severities.map((severity) => {
        const findings = report.findings.filter((finding) => finding.severity === severity && finding.verdict !== "refuted");
        const confirmed = findings.filter((finding) => finding.verdict === "confirmed").length;
        return <section key={severity} className="studio-slop-panel studio-security-metric" data-severity={severity}>
          <h2>{severityLabel(severity)}</h2><p><strong>{findings.length}</strong></p><span>{t("{0} confirmed", confirmed)}</span>
        </section>;
      })}
    </div>
    <section className="studio-slop-panel studio-slop-findings studio-security-findings" aria-label={t("Findings")}>
      <header><h2>{t("Findings")}</h2><code>{report.findings.length}</code>
        <span>{t("{0} confirmed by a second check", report.findings.filter((item) => item.verdict === "confirmed").length)}</span>
      </header>
      {report.findings.length > 0 ? <ul>{report.findings.map((finding, index) => <li key={index}>
        <button type="button" data-testid="security-finding" aria-pressed={selected === index} onClick={() => onSelect(index)}>
          <SeverityTag severity={finding.severity} />
          <span className="studio-security-finding-label"><strong title={finding.title}>{finding.title}</strong><code>{finding.file}:{finding.line}</code></span>
          <span>{verdictLabel(finding.verdict)}</span>
        </button>
      </li>)}</ul> : <p>{t("The imported report contains no findings.")}</p>}
    </section>
  </>;
}

export function SecurityScreen({ repo, checkout }: { repo: string; checkout: string }) {
  const [workspace, setWorkspace] = useState<SecurityWorkspace>();
  const [scope, setScope] = useState<SecurityScope | "threat">("full");
  const [selected, setSelected] = useState(0);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    securityData.workspace().then(
      (value) => { if (active) setWorkspace(value); },
      (failure: unknown) => { if (active) setError(String(failure)); },
    );
    return () => { active = false; };
  }, []);

  const report = scope === "full" ? workspace?.full : scope === "branch" ? workspace?.branch_report : undefined;
  const finding = report?.findings[selected];
  const threat = workspace?.threat_model;

  function changeScope(next: typeof scope) {
    if (importing) return;
    setScope(next);
    setSelected(0);
    setEditing(false);
    setError("");
  }

  async function importFile(file: File) {
    if (scope === "threat" || !workspace || importing) return;
    setError("");
    setImporting(true);
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error(t("The report must be 4 MiB or smaller."));
      const imported = await securityData.import(scope, await file.text(), checkout);
      setWorkspace((previous) => previous && { ...previous, [scope === "full" ? "full" : "branch_report"]: imported });
      setSelected(0);
      setEditing(false);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setImporting(false);
    }
  }

  return <main className="studio-slop studio-security" data-testid="security-screen">
    <div className="studio-slop-scroll">
      <header className="studio-slop-header">
        <div>
          <p className="studio-slop-eyebrow">{repo} / {t("Code health")}</p>
          <h1>{t("AI Security")}</h1>
          <div className="studio-slop-meta">
            {workspace?.branch && <code><GitBranch size={12} />{workspace.branch}</code>}
            <span>security-audit · Cloudflare</span>
          </div>
        </div>
        <div className="studio-slop-actions">
          <input ref={input} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label={t("Security report file")}
            onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void importFile(file); }} />
          <Button size="sm" variant="outline" disabled={!workspace || scope === "threat" || importing} onClick={() => input.current?.click()}>
            {importing ? <RefreshCw size={14} className="animate-spin" /> : <Upload size={14} />}{t("Import report")}
          </Button>
          <Button size="sm" disabled={!finding || finding.verdict === "refuted"} onClick={() => setEditing(true)}><Wrench size={14} />{t("Prepare remediation")}</Button>
        </div>
      </header>
      <div className="studio-slop-scopes">
        <Segmented label={t("Security views")} value={scope} onChange={changeScope} options={[["full", t("Full audit")], ["branch", t("This branch")], ["threat", t("Threat model")]]} />
        {report && <span>{t("Imported {0}", new Date(report.imported_at_ms).toLocaleString())}</span>}
        {threat && scope !== "threat" && <Button size="sm" variant="ghost" className="ms-auto" onClick={() => changeScope("threat")}><FileText size={13} /><code>{threat.path}</code></Button>}
      </div>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {!workspace && !error && <p role="status">{t("Reading security workspace…")}</p>}
      {workspace && scope === "threat" && <section className="studio-slop-panel studio-security-threat">
        {workspace.threat_error ? <p role="alert" className="text-bad">{workspace.threat_error}</p> : threat ? <><code>{threat.path}</code><div className="prose-doc"><Markdown skipHtml disallowedElements={["a", "img"]} unwrapDisallowed>{threat.markdown}</Markdown></div></> :
          <><h2>{t("No threat model found")}</h2><p>{t("Add THREAT-MODEL.md to the repository to document its trust boundaries.")}</p></>}
      </section>}
      {workspace && scope !== "threat" && !report && <section className="studio-slop-panel studio-slop-empty">
        <h2>{t("Import a Cloudflare security report")}</h2>
        <p>{scope === "full" ? t("Select final.json from the Cloudflare full audit.") : t("Select the JSON output of the Cloudflare diff review gate for this branch.")}</p>
      </section>}
      {report && <div className="studio-slop-layout" data-inspecting={!!finding}>
        <div className="studio-slop-primary">
          <div className="studio-slop-panel studio-security-context"><ShieldCheck size={14} />
            <span>{report.model || t("Imported report")}</span>
            {report.units !== null && <span>{t("{0} units", report.units)}</span>}
            {report.commit && <code>{report.commit.slice(0, 12)}</code>}
            {report.commit && workspace?.head && !workspace.head.startsWith(report.commit) && <span className="studio-security-tag" data-severity="high">{t("Different checkout commit")}</span>}
            {report.partial && <span className="studio-security-tag" data-severity="high">{t("Partial coverage")}</span>}
            {report.gaps > 0 && <span>{t("{0} audit gaps", report.gaps)}</span>}
            {report.omitted > 0 && <span>{t("{0} findings omitted upstream", report.omitted)}</span>}
          </div>
          {editing && finding && <SecurityRemediation key={selected} finding={finding} onClose={() => setEditing(false)} />}
          <SecurityFindings report={report} selected={selected} onSelect={(index) => { setSelected(index); setEditing(false); }} />
        </div>
        {finding && <SecurityInspector finding={finding} onPrepare={() => setEditing(true)} />}
      </div>}
    </div>
  </main>;
}
