import { BookOpen, ChevronRight, FolderGit2, Sparkles, X } from "lucide-react";
import { useEffect } from "react";
import type { Project } from "../../lib/types";
import { t } from "../../lib/i18n";
import { APP_VERSION, LINKS } from "../../lib/version";
import { Logo } from "./Logo";
import { graphiteEnabled, GraphiteTitleBar } from "../graphite/TitleBar";

interface HomeProps {
  onOpen: () => void;
  error: string | null;
  /** Repositories opened before, most recent first. */
  projects?: Project[];
  onSwitch?: (path: string) => void;
  onForget?: (path: string) => void;
  onGuide?: () => void;
  /** Start a new project from an idea. */
  onNew?: () => void;
  /** Opens a page of the project in the browser. */
  onLink?: (url: string) => void;
}

/** What Studio shows when no repository is open: who it is, what it does and where to start. */
export function Home({ onOpen, error, projects = [], onSwitch, onForget, onGuide, onNew, onLink }: HomeProps) {
  useOpenShortcut(onOpen);
  const graphite = graphiteEnabled();
  return (
    <main className="studio-home flex h-full flex-col" data-tauri-drag-region>
      {graphite && <GraphiteTitleBar title="Conclave Studio" section={t("Home")} themeControl />}
      <div className="studio-home-layout flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10" data-tauri-drag-region>
        <div className="studio-home-hero flex flex-col items-center">
          <Hero />
          <div className="studio-home-actions mt-7 flex flex-wrap items-center gap-2">
            <button onClick={onOpen} className="graphite-primary flex h-9 items-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">
              {t("Open a repository…")}
              <kbd className="font-sans text-2xs font-normal opacity-70">⌘O</kbd>
            </button>
            {onNew && (
              <button onClick={onNew} className="flex h-9 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-hover">
                {t("New project")}
                <Sparkles size={14} className="text-ink-2" />
              </button>
            )}
            {onGuide && (
              <button onClick={onGuide} className="flex h-9 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-hover">
                {t("Instruction manual")}
                <BookOpen size={14} className="text-ink-2" />
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-4 max-w-md text-center text-xs text-bad">
              {error}
            </p>
          )}
        </div>
        {(graphite || projects.length > 0) && <Recent projects={projects} onSwitch={onSwitch} onForget={onForget} />}
      </div>
      <Footer onLink={onLink} />
    </main>
  );
}

function Hero() {
  return (
    <>
      <Logo size={88} className="studio-home-mark drop-shadow-[0_12px_28px_color-mix(in_srgb,var(--accent)_35%,transparent)]" />
      <div className="mt-5 flex items-center gap-2">
        <h1 className="text-[28px] leading-9 font-semibold tracking-tight">Conclave Studio</h1>
        <span className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-2xs text-ink-2">
          <span className="size-1.5 rounded-full bg-ok" />v{APP_VERSION}
        </span>
      </div>
      <h2 className="studio-home-title mt-8 text-center text-[44px] leading-[1.15] font-semibold tracking-tight">
        {t("Software engineering,")}
        <br />
        <span className="text-primary-text">{t("gone agentic.")}</span>
      </h2>
      <p className="studio-home-description mt-4 max-w-md text-center text-base text-ink-2">{t("A team of AI agents proposes ADRs, specs and code in your repo. You make the calls.")}</p>
    </>
  );
}

function Recent({ projects, onSwitch, onForget }: Pick<HomeProps, "onSwitch" | "onForget"> & { projects: Project[] }) {
  return (
    <section className="studio-home-recent mt-10 w-full max-w-[560px]">
      <h3 className="px-1 pb-2 text-xs font-semibold text-ink-2">{t("Recent")}</h3>
      {projects.length === 0 && <p className="px-1 text-sm text-ink-2">{t("Open a repository to see it here.")}</p>}
      <ul aria-label={t("Recent repositories")} className="empty:hidden overflow-hidden rounded-xl border border-line bg-surface">
        {projects.map((p) => (
          <li key={p.path} className="group flex items-center border-b border-line last:border-b-0 hover:bg-hover">
            <button onClick={() => onSwitch?.(p.path)} disabled={!p.exists} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left disabled:opacity-50">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
                <FolderGit2 size={15} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-mono text-sm font-semibold">{p.name}</span>
                <span className="truncate font-mono text-2xs text-ink-3">{p.exists ? p.path : t("Folder not found")}</span>
              </span>
              <ChevronRight size={14} className="shrink-0 text-ink-3" />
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

function Footer({ onLink }: Pick<HomeProps, "onLink">) {
  return (
    <footer className="flex items-center gap-4 px-6 pb-4 text-2xs text-ink-3">
      <span className="font-mono">Conclave Studio {APP_VERSION}</span>
      {onLink && (
        <>
          <button onClick={() => onLink(LINKS.release)} className="text-primary-text hover:underline">
            {t("What's new in {0}", APP_VERSION)}
          </button>
          <span className="flex-1" />
          <button onClick={() => onLink(LINKS.repo)} className="hover:text-ink">
            GitHub
          </button>
        </>
      )}
    </footer>
  );
}

/** ⌘O (Ctrl+O elsewhere) opens the folder picker. */
function useOpenShortcut(onOpen: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}
