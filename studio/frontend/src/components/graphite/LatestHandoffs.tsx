import { ArrowUpRight } from "lucide-react";
import { activityVerb, ago } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Activity } from "../../lib/types";

export function LatestHandoffs({ activity, now, onFlow }: { activity: Activity[]; now: number; onFlow: () => void }) {
  return (
    <section className="graphite-board-panel" aria-label={t("Latest handoffs")}>
      <header className="graphite-panel-heading flex flex-wrap items-center justify-between gap-2">
        <h2>{t("Latest handoffs")}</h2>
        <button className="flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink" onClick={onFlow}>
          {t("Open handoff flow")} <ArrowUpRight size={13} />
        </button>
      </header>
      {activity.length === 0 ? (
        <p className="px-4 py-3 text-xs text-ink-2">{t("No handoffs yet. They show up here as the team works.")}</p>
      ) : (
        <ul className="min-h-0 overflow-y-auto">
          {activity.slice(0, 3).map((item) => (
            <li key={`${item.handoff.artifact}:${item.handoff.at_ms}`} className="border-b border-line px-4 py-2.5 last:border-b-0">
              <div className="flex items-center justify-between gap-2 font-mono text-2xs">
                <span>{item.handoff.artifact}</span>
                <span className="text-ink-2">{ago(item.handoff.at_ms, now)}</span>
              </div>
              <p className="mt-1 truncate text-xs text-ink-2">{activityVerb(item)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
