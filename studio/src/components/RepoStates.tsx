import { FolderCog, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { t } from "../lib/i18n";

/** Covers the window while a repository is read: a large one takes a moment. */
export function Opening({ name }: { name: string | null }) {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[var(--glow-0)]/80 backdrop-blur-sm" data-tauri-drag-region>
      <LoaderCircle size={22} className="text-accent motion-safe:animate-spin" />
      <p className="text-[13px] font-semibold">{name ? t("Opening {0}…", name) : t("Opening…")}</p>
      <p className="text-xs text-ink-2">{t("Reading its documents and the handoff log.")}</p>
    </div>
  );
}

interface SetupRepoProps {
  repo: string;
  /** Write the default config. Rejects with the reason when it cannot. */
  onInit: () => Promise<void>;
}

const WRITES: [string, string][] = [
  [".conclave/config.toml", t("the settings, with the stack and SDD framework detected in the repo")],
  [".gitignore", t("one line, so the local search memory stays out of git")],
  ["docs/ideas, docs/adr, docs/specs, docs/sprints", t("where documents go; each folder appears with its first document")],
];

/** Shown in place of every screen when the open repository has no conclave config. */
export function SetupRepo({ repo, onInit }: SetupRepoProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const init = () => {
    setBusy(true);
    setError(null);
    onInit().catch((e: unknown) => setError(String(e))).finally(() => setBusy(false));
  };
  return (
    <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 px-6" data-tauri-drag-region>
      <FolderCog size={28} className="text-ink-3" />
      <h1 className="text-lg font-semibold">{t("Set up conclave in")}{" "}{repo}</h1>
      <p className="max-w-md text-center text-[13px] text-ink-2">{t("This repository has no conclave config yet, so there are no ideas, ADRs or specs to show. Setting it up changes nothing in your code.")}</p>
      <dl aria-label={t("What setup writes")} className="w-[460px] overflow-hidden rounded-[9px] border border-line bg-surface">
        {WRITES.map(([file, what]) => (
          <div key={file} className="border-b border-line px-3 py-2 last:border-b-0">
            <dt className="font-mono text-xs font-semibold">{file}</dt>
            <dd className="text-xs text-ink-2">{what}</dd>
          </div>
        ))}
      </dl>
      <button onClick={init} disabled={busy} className="flex h-8 items-center gap-2 rounded-[9px] bg-accent px-4 text-[13px] font-semibold text-on-accent disabled:opacity-60">
        {busy && <LoaderCircle size={13} className="motion-safe:animate-spin" />}
        {busy ? t("Setting up…") : t("Set up conclave")}
      </button>
      {error && (
        <p role="alert" className="max-w-md text-center text-xs text-bad">
          {error}
        </p>
      )}
      <p className="max-w-md text-center text-xs text-ink-3">
        {t("To choose the language, folders or team mode yourself, run")}{" "}<code className="rounded bg-hover px-1 font-mono text-ink-2">conclave init</code>{" "}{t("in a terminal at the repository. The board appears here as soon as the config exists.")}
      </p>
    </main>
  );
}
