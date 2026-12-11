import { FolderGit2, X } from "lucide-react";
import type { Project } from "../lib/types";
import { t } from "../lib/i18n";

interface OpenRepoProps {
  onOpen: () => void;
  error: string | null;
  /** Repositories opened before, most recent first. */
  projects?: Project[];
  onSwitch?: (path: string) => void;
  onForget?: (path: string) => void;
}

export function OpenRepo({ onOpen, error, projects = [], onSwitch, onForget }: OpenRepoProps) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-4" data-tauri-drag-region>
      <FolderGit2 size={28} className="text-ink-3" />
      <h1 className="text-lg font-semibold">{t("Open a repository")}</h1>
      <p className="max-w-sm text-center text-[13px] text-ink-2">{t("Pick a repo set up with conclave. Studio reads its ideas, ADRs and specs, and keeps the board in sync with the files.")}</p>
      <button onClick={onOpen} className="h-8 rounded-[9px] bg-accent px-4 text-[13px] font-semibold text-on-accent">
        {t("Choose folder…")}
      </button>
      {error && (
        <p role="alert" className="max-w-md text-center text-xs text-bad">
          {error}
        </p>
      )}
      {projects.length > 0 && <Recent projects={projects} onSwitch={onSwitch} onForget={onForget} />}
    </main>
  );
}

function Recent({ projects, onSwitch, onForget }: Pick<OpenRepoProps, "onSwitch" | "onForget"> & { projects: Project[] }) {
  return (
    <section className="mt-2 w-[420px]">
      <h2 className="px-2 pb-1 text-[11px] font-semibold text-ink-3">{t("Recent")}</h2>
      <ul aria-label={t("Recent repositories")} className="overflow-hidden rounded-[9px] border border-line bg-surface">
        {projects.map((p) => (
          <li key={p.path} className="group flex items-center border-b border-line last:border-b-0 hover:bg-hover">
            <button onClick={() => onSwitch?.(p.path)} disabled={!p.exists} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left disabled:opacity-50">
              <FolderGit2 size={14} className="shrink-0 text-ink-3" />
              <span className="font-mono text-xs font-semibold">{p.name}</span>
              <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-ink-3">{p.exists ? p.path : t("Folder not found")}</span>
            </button>
            {onForget && (
              <button onClick={() => onForget(p.path)} aria-label={t("Remove {0} from the list", p.name)} title={t("Remove from the list")} className="mr-2 rounded p-0.5 text-ink-3 opacity-0 hover:text-ink focus:opacity-100 group-hover:opacity-100">
                <X size={12} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
