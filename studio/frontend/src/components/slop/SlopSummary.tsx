import type { SlopReport, SlopRun } from "../../data/slop";
import { t } from "../../lib/i18n";

export const DAY = 24 * 60 * 60 * 1000;

export const formatScore = (score: number) => score.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function ScoreHistory({ runs, limit, full }: { runs: SlopRun[]; limit?: number | null; full: boolean }) {
  const recent = runs.filter((run) => run.at_ms >= Date.now() - 30 * DAY);
  const visible = full ? recent : runs.slice(-14);
  const y = (score: number) => 78 - score / Math.max(30, limit ?? 0, ...visible.map((run) => run.score)) * 68;
  const x = (index: number) => visible.length > 1 ? 9 + index * 582 / (visible.length - 1) : 300;
  const points = visible.map((run, index) => `${x(index)},${y(run.score)}`).join(" ");
  return <section className="studio-slop-panel studio-slop-chart">
    <header><h2>{t("Score per run")}</h2><span>{full ? t("Last 30 days") : t("{0} recent runs", visible.length)}</span>
      {limit != null && <code>{t("Max {0}", limit)}</code>}
    </header>
    {visible.length > 0 ? <svg viewBox="0 0 600 88" preserveAspectRatio="none" role="img"
      aria-label={t("Scores in run order: {0}", visible.map((run) => formatScore(run.score)).join(", "))}>
      {limit != null && <line className="studio-slop-threshold" x1="0" x2="600" y1={y(limit)} y2={y(limit)} vectorEffect="non-scaling-stroke" />}
      <polyline className="studio-slop-trend" points={points} fill="none" vectorEffect="non-scaling-stroke" />
      {visible.map((run, index) => <circle key={index} cx={x(index)} cy={y(run.score)} r={visible.length > 1 ? "2" : "3"}>
        <title>{new Date(run.at_ms).toLocaleString()} · {formatScore(run.score)}</title>
      </circle>)}
    </svg> : <p>{t("Run SlopLens to start tracking scores.")}</p>}
  </section>;
}

export function SlopMetrics({ report, runs }: { report: SlopReport; runs: SlopRun[] }) {
  const { summary, max_score: limit, passed } = report;
  const first = runs.find((run) => run.at_ms >= Date.now() - 7 * DAY);
  const change = first && runs.at(-1) !== first ? summary.score - first.score : null;
  return <div className="studio-slop-metrics">
    <section className="studio-slop-panel">
      <header><h2>{t("Slop score")}</h2><span className="studio-slop-badge" data-tone={passed ? "ok" : "bad"}>{passed ? t("Passing") : t("Failing")}</span></header>
      <p><strong data-testid="slop-score">{formatScore(summary.score)}</strong> {limit === null ? "/ 100" : t("/ {0} max", limit)}</p>
      <span>{t("SlopLens uses the repository’s gate rules.")}</span>
    </section>
    <section className="studio-slop-panel"><header><h2>{t("Findings")}</h2></header>
      <p><strong>{summary.errors + summary.warnings}</strong></p><span>{t("{0} errors · {1} warnings", summary.errors, summary.warnings)}</span>
    </section>
    <section className="studio-slop-panel"><header><h2>{t("Files affected")}</h2></header>
      <p><strong>{report.files.filter((file) => file.findings.length > 0).length}</strong></p><span>{t("{0} files scanned", summary.files)}</span>
    </section>
    <section className="studio-slop-panel"><header><h2>{t("This week")}</h2></header>
      <p><strong data-tone={change !== null && change < 0 ? "ok" : undefined}>{change === null ? "–" : `${change > 0 ? "+" : ""}${formatScore(change)}`}</strong></p>
      <span>{change === null ? t("Waiting for another run") : t("From {0} this week", formatScore(first?.score ?? 0))}</span>
    </section>
  </div>;
}

export function SlopRanking({ label, caption, items }: {
  label: string; caption: string; items: { key: string; title: string; count: number; code?: string }[];
}) {
  const ranked = [...items].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)).slice(0, 5);
  const max = ranked[0]?.count || 1;
  return <section className="studio-slop-panel studio-slop-ranking">
    <header><h2>{label}</h2><span>{caption}</span></header>
    {ranked.length ? <ul>{ranked.map((item) => <li key={item.key}>
      <span title={item.title}>{item.code && <code>{item.code}</code>}{item.title}</span>
      <div className="studio-slop-bar" aria-hidden="true"><i style={{ width: `${item.count / max * 100}%` }} /></div><code>{item.count}</code>
    </li>)}</ul> : <p>{t("No findings to rank.")}</p>}
  </section>;
}
