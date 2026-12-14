import { plural, t } from "../../lib/i18n";
import type { Project as Remembered } from "../../lib/types";
import { BackButton, CARD } from "./Frame";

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

interface GetStartedProps {
  previous: Remembered[];
  importPrevious: boolean;
  onImport: (checked: boolean) => void;
  busy: boolean;
  onBack: () => void;
  onSkip: () => void;
}

/** Under the start screen at the end of onboarding: importing a previous install's projects, Back, and Skip to Home. */
export function GetStarted({ previous, importPrevious, onImport, busy, onBack, onSkip }: GetStartedProps) {
  return (
    <>
      {previous.length > 0 && <ImportPrevious previous={previous} checked={importPrevious} onChange={onImport} />}
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <span className="flex-1" />
        <button onClick={onSkip} disabled={busy} className="h-10 rounded-full px-4 text-base font-medium text-ink-2 hover:text-ink disabled:opacity-50">
          {t("Skip, go to Home")}
        </button>
      </div>
    </>
  );
}
