import { ArrowRight, FileText, GitBranch, LayoutDashboard, ShieldCheck } from "lucide-react";
import { t } from "../../lib/i18n";
import { Logo } from "../home/Logo";

export function GraphiteWelcome({ onNext, onSkip, busy, error, nextLabel }: {
  onNext: () => void;
  nextLabel?: string;
  onSkip: () => void;
  busy: boolean;
  error: string | null;
}) {
  return (
    <section className="graphite-welcome">
      <div className="graphite-welcome-copy">
        <div className="flex items-center gap-3 font-semibold"><Logo size={32} decorative /> Conclave Studio</div>
        <h1><span>{t("Bring your repo.")}</span><span>{t("Keep the final say.")}</span></h1>
        <p className="max-w-[430px] text-ink-2">{t("Work from a shared spec, review decisions, and send work to the agents you already use.")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button className="graphite-primary graphite-launch-button" onClick={onNext} disabled={busy}>
            {nextLabel ?? t("Connect runtimes")} <ArrowRight size={16} />
          </button>
          <button className="graphite-launch-button border border-line bg-surface" onClick={onSkip} disabled={busy}>{t("Skip to Home")}</button>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
      <aside className="graphite-welcome-preview" aria-label={t("Workspace preview")}>
        <p className="text-xs font-medium tracking-widest text-ink-2 uppercase">{t("Workspace preview")}</p>
        <div className="graphite-preview-frame">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
            <LayoutDashboard size={16} /> {t("Team board")}
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-3">
            {([
              [FileText, t("Spec"), "SPEC-0001", t("Ready")],
              [GitBranch, t("Code"), "SPEC-0001 · T1", t("Working")],
              [ShieldCheck, t("Review"), "SPEC-0001 · T2", t("Done")],
            ] as const).map(([Icon, label, id, status]) => (
              <div key={label} className="min-w-0 rounded-lg border border-line bg-surface p-3">
                <div className="mb-6 flex items-center gap-1.5 text-xs font-semibold"><Icon size={13} className="shrink-0 text-primary-text" /> {label}</div>
                <p className="truncate font-mono text-2xs text-ink-2">{id}</p>
                <p className="mt-3 text-xs text-ok">{status}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="max-w-[380px] text-sm text-ink-2">{t("ADRs, specs and tasks are markdown files in git. Nothing lives only in the app.")}</p>
      </aside>
    </section>
  );
}
