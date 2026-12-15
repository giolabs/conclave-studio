import { Plus, WandSparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { slopData, type SlopDetail, type SlopFinding } from "../../data/slop";
import { t } from "../../lib/i18n";

export interface LocatedFinding extends SlopFinding {
  file: string;
  author?: string;
}

export const ruleLabel = (name: string) => name.replaceAll("-", " ");

export function authorLabel(author?: string) {
  if (!author) return t("Unattributed");
  return author === "Not Committed Yet" ? t("Uncommitted") : author;
}

export function SlopInspector({ finding, onFix }: { finding: LocatedFinding; onFix: () => void }) {
  const { file, line, rule } = finding;
  const [detail, setDetail] = useState<SlopDetail>();
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    slopData.detail(file, line, rule).then(
      (value) => { if (current) setDetail(value); },
      (failure: unknown) => { if (current) setError(String(failure)); },
    );
    return () => { current = false; };
  }, [file, line, rule]);

  async function addGuidance() {
    setSaving(true);
    setError("");
    try {
      setAdded(await slopData.addGuidance(rule) ?? "");
    } catch (failure) {
      setError(String(failure));
    } finally {
      setSaving(false);
    }
  }

  return <aside className="studio-slop-panel studio-slop-inspector" aria-label={t("Finding details")} data-testid="slop-inspector">
    <div className="studio-slop-inspector-title">
      <code>{rule}</code><span className="studio-slop-badge" data-tone={finding.severity === "error" ? "bad" : "warn"}>{finding.severity === "error" ? t("Error") : t("Warning")}</span>
    </div>
    <h2>{ruleLabel(finding.name)}</h2>
    <p className="studio-slop-location"><code>{file}:{line}</code> · {authorLabel(finding.author)}</p>
    {detail && detail.lines.length > 0 && <pre className="studio-slop-source" aria-label={t("Source excerpt")}>
      {detail.lines.map(([number, text]) => <span key={number} data-current={number === line}><span>{number}</span><code>{text || " "}</code></span>)}
    </pre>}
    <h3>{t("Finding")}</h3>
    <p>{finding.message}</p>
    {detail?.why && <><h3>{t("Why it matters")}</h3><p>{detail.why}</p></>}
    <h3>{t("Suggested fix")}</h3>
    <p>{finding.fix}</p>
    <Button variant="outline" size="sm" onClick={onFix}><WandSparkles size={13} />{t("Fix with a bot")}</Button>
    {detail?.guidance && <div className="studio-slop-guidance">
      <h3>{t("Guidance for CLAUDE.md")}</h3>
      <blockquote>{detail.guidance}</blockquote>
      <Button size="sm" variant="outline" disabled={saving || !!added} onClick={() => void addGuidance()}><Plus size={13} />{t("Add to CLAUDE.md")}</Button>
      {added && <p role="status">{t("Guidance saved in {0}.", added)}</p>}
    </div>}
    {error && <p role="alert" className="text-bad">{error}</p>}
  </aside>;
}
