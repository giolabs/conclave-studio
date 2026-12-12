import { FolderOpen, FolderPlus, LayoutDashboard, type LucideIcon, Map as MapIcon, WandSparkles } from "lucide-react";
import { plural, t } from "../../lib/i18n";
import type { Project as Remembered } from "../../lib/types";
import { BackButton, CARD, StepHeader } from "./Frame";

const NEXT: [LucideIcon, string, string][] = [
  [WandSparkles, t("Setup wizard"), t("Only if the repo has no conclave yet: framework, language, folders.")],
  [LayoutDashboard, t("Your board"), t("ADRs, specs and the six bots of this repo, ready for your first idea.")],
  [MapIcon, t("Guided tour"), t("A short walk through the board, the inbox and the flow.")],
];

function ImportPrevious({ previous, checked, onChange }: { previous: Remembered[]; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 px-4 py-3.5 ${CARD} rounded-xl`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium text-ink">{plural(previous.length, "Also import {0} project from a previous install", "Also import {0} projects from a previous install")}</span>
        <span className="truncate text-xs text-ink-3">{t("{0}. Off by default: a fresh install starts empty.", previous.map((p) => p.name).join(", "))}</span>
      </span>
    </label>
  );
}

function AddProject({ busy, onChoose }: { busy: boolean; onChoose: () => void }) {
  return (
    <div className={`flex flex-col gap-[18px] rounded-2xl p-[22px] ${CARD}`}>
      <div className="flex flex-wrap items-center gap-3.5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-text">
          <FolderPlus size={22} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-semibold text-ink">{t("Open a git repository")}</span>
          <span className="text-sm text-ink-2">{t("Any folder with a .git directory. Studio never pushes without you.")}</span>
        </span>
        <button onClick={onChoose} disabled={busy} className="flex h-[38px] shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          <FolderOpen size={15} /> {busy ? t("Opening…") : t("Choose folder…")}
        </button>
      </div>
      <span className="h-px bg-line" />
      <span className="text-2xs font-semibold tracking-wider text-ink-3 uppercase">{t("What happens next")}</span>
      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {NEXT.map(([Icon, title, body], i) => (
          <li key={title} className="flex flex-col gap-2 rounded-xl bg-subtle p-3.5">
            <span className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">{i + 1}</span>
              <Icon size={14} className="text-ink-2" />
              <span className="text-sm font-semibold text-ink">{title}</span>
            </span>
            <span className="text-xs leading-4 text-ink-2">{body}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface GetStartedProps {
  previous: Remembered[];
  importPrevious: boolean;
  onImport: (checked: boolean) => void;
  busy: boolean;
  error: string | null;
  onChoose: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/** Step 4: open the first repository, which is set up like any project added later, or go to Home. */
export function GetStarted({ previous, importPrevious, onImport, busy, error, onChoose, onBack, onSkip }: GetStartedProps) {
  return (
    <section className="flex w-full max-w-[720px] flex-col gap-6">
      <StepHeader title={t("Add your first project")}>{t("Pick a git repository on this Mac. Setup happens there, in the same wizard every time you add a project.")}</StepHeader>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <AddProject busy={busy} onChoose={onChoose} />
      {previous.length > 0 && <ImportPrevious previous={previous} checked={importPrevious} onChange={onImport} />}
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <span className="flex-1" />
        <button onClick={onSkip} disabled={busy} className="h-10 rounded-full px-4 text-base font-medium text-ink-2 hover:text-ink disabled:opacity-50">
          {t("Skip, go to Home")}
        </button>
      </div>
    </section>
  );
}
