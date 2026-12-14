import { ArrowUp, FileText, GitPullRequest, LockKeyhole } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { architectureData, type ArchitectureEdge } from "../../data/architecture";
import { useApi } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { DocumentView } from "../../lib/types";

export function ArchitectureReview({ doc, edge, canRequestChanges, onOpenRevision }: {
  doc: DocumentView;
  edge?: ArchitectureEdge;
  canRequestChanges: boolean;
  onOpenRevision: (id: string) => void;
}) {
  const api = useApi();
  const [note, setNote] = useState("");
  const [ruleIndex, setRuleIndex] = useState(0);
  const [pending, setPending] = useState<"request" | "revision">();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const rule = edge?.conflicts[ruleIndex] ?? edge?.conflicts[0];
  const target = rule && edge ? { spec: doc.id, from: edge.from, to: edge.to, adr: rule.adr, rule: rule.rule } : undefined;

  async function requestChanges() {
    if (!canRequestChanges || sent || pending || !note.trim()) return;
    setPending("request");
    setError("");
    try {
      if (target) await architectureData.requestChanges(target, note);
      else await api.requestChanges(doc.id, note);
      setSent(true);
      setNote("");
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(undefined);
    }
  }

  async function proposeRevision() {
    if (!target) return;
    setPending("revision");
    setError("");
    try {
      onOpenRevision(await architectureData.proposeRevision(target));
    } catch (failure) {
      setError(String(failure));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <section className="studio-architecture-review" data-testid="architecture-review" aria-label={t("Review changes")}>
      {edge && edge.conflicts.length > 1 && <label className="studio-architecture-filter studio-architecture-review-feedback">
        <span>{t("Rule to review")}</span>
        <select value={ruleIndex} disabled={!!pending} onChange={(event) => setRuleIndex(Number(event.target.value))}>
          {edge.conflicts.map((item, index) => <option value={index} key={`${item.adr}:${item.rule}`}>{item.adr} · {item.rule}</option>)}
        </select>
      </label>}
      <form className="studio-architecture-review-card" data-action="request" onSubmit={(event) => { event.preventDefault(); void requestChanges(); }}>
        <h2><span className="studio-architecture-review-dot" aria-hidden="true" />{t("Request changes to {0}", doc.id)}</h2>
        <div className="studio-architecture-review-file"><FileText size={13} /><code>{doc.path}</code><span>{t("SPEC under review")}</span></div>
        <label className="studio-architecture-review-note">
          <span>{t("Note to the Tech Lead")}</span>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4}
            disabled={!canRequestChanges || sent || !!pending} required placeholder={t("Describe what should change in the SPEC.")} />
        </label>
        <footer>
          {edge && rule && <div className="studio-architecture-review-context">
            {edge.tasks.length > 0 && <code className="studio-architecture-tag">{edge.tasks.join(", ")}</code>}
            <code className="studio-architecture-tag" data-tone="rule">{rule.rule}</code>
          </div>}
          <Button type="submit" size="sm" className="studio-architecture-send" disabled={!canRequestChanges || sent || !note.trim() || !!pending}><ArrowUp size={14} />{t("Send request")}</Button>
        </footer>
      </form>
      {rule && <article className="studio-architecture-review-card">
        <h2><span className="studio-architecture-review-dot" aria-hidden="true" />{t("Propose an ADR revision")}</h2>
        <div className="studio-architecture-review-file"><GitPullRequest size={13} /><code>{rule.adr} · {rule.rule}</code><span>{t("Accepted ADR")}</span></div>
        <p>{t("Open a separate proposal to discuss changing {0}.", rule.rule)}</p>
        <p className="studio-architecture-review-policy"><LockKeyhole size={13} />{t("{0} stays in force during review.", rule.adr)}</p>
        <footer><Button type="button" size="sm" variant="outline" disabled={!!pending} onClick={() => void proposeRevision()}>{t("Start a revision proposal")}</Button></footer>
      </article>}
      {sent && <p role="status" className="studio-architecture-review-feedback text-ok">{t("Change request sent to the Tech Lead.")}</p>}
      {!canRequestChanges && !sent && <p className="studio-architecture-review-feedback">{t("The SPEC must be with the Product Owner to send it back for changes.")}</p>}
      {error && <p role="alert" className="studio-architecture-review-feedback text-bad">{error}</p>}
    </section>
  );
}
