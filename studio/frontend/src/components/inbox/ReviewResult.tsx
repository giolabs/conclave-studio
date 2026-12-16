import { Check, Clock3, FileDiff, TriangleAlert } from "lucide-react";
import { t } from "../../lib/i18n";
import type { GreyReview } from "../../lib/types";

export function ReviewResult({ review, running }: { review: GreyReview; running: boolean }) {
  const interrupted = review.outcome === "running" && !running;
  const failed = review.outcome === "failed" || interrupted;
  const Icon = failed ? TriangleAlert : running ? Clock3 : review.patch ? FileDiff : Check;
  const title = running ? t("Review in progress") : failed ? t("Review interrupted") : t("Review complete");
  return <section aria-label={t("Review result")} className="grid gap-2.5 rounded-xl border border-line bg-surface p-3.5">
    <div className="flex items-center gap-2">
      <Icon size={16} className={failed ? "text-bad" : "text-primary-text"} aria-hidden />
      <h3 className="text-sm font-semibold" role="status">{title}</h3>
    </div>
    <p className="text-xs text-ink-2">
      {running ? t("The agent is reviewing the missing fields using the repository.")
        : review.patch ? t("Review what changed in the file during this run before deciding.")
        : failed ? t("Open the document to review its current contents, or try again.")
        : t("The run finished without recorded changes to this document.")}
    </p>
    {review.error && <p className="break-words text-xs text-bad">{t(review.error)}</p>}
    {review.patch && <details open className="min-w-0">
      <summary className="cursor-pointer text-xs font-semibold">{t("Show Markdown changes")}</summary>
      <pre aria-label={t("Markdown changes")} className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-subtle p-2 font-mono text-xs">
        {review.patch.trimEnd().split("\n").map((line, i) => <span key={i} className={`block ${line.startsWith("+") ? "text-ok" : line.startsWith("-") ? "text-bad" : "text-ink-2"}`}>{line || " "}</span>)}
      </pre>
      {review.truncated && <p className="mt-2 text-xs text-ink-2">{t("Open the document to see the rest of the changes.")}</p>}
    </details>}
  </section>;
}
