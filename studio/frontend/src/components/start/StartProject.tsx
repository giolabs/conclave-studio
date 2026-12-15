import { ArrowRight, ChevronRight, Folder, FolderGit2, FolderOpen, LoaderCircle, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { DiscoveryApi } from "../../lib/discovery";
import { t } from "../../lib/i18n";
import type { Project } from "../../lib/types";

type Choice = "existing" | "new";

function Flow({ steps }: { steps: string[] }) {
  return (
    <p className="flex flex-wrap items-center gap-1.5 rounded-lg bg-subtle px-3 py-2 text-xs font-medium text-ink-2">
      {steps.map((s, i) => (
        <span key={s} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight size={12} className="text-ink-3" />}
          {s}
        </span>
      ))}
    </p>
  );
}

function ChoiceCard({ id, choice, onPick, icon: Icon, title, about, children, compact = false }: { id: Choice; choice: Choice; onPick: (c: Choice) => void; icon: typeof Sparkles; title: string; about: string; children: ReactNode; compact?: boolean }) {
  const on = id === choice;
  return (
    <section aria-label={title} data-selected={on} className={`studio-project-choice flex flex-1 cursor-pointer flex-col gap-3.5 rounded-2xl border bg-surface p-5 ${on ? "border-primary ring-1 ring-primary" : "border-line"}`} onClick={() => onPick(id)}>
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] ${on ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary-text"}`}>
          <Icon size={19} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{title}</span>
          <span className="text-sm text-ink-2">{about}</span>
        </span>
        <input type="radio" name="start" aria-label={title} checked={on} onChange={() => onPick(id)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
      </div>
      {compact ? <div className="studio-project-details" hidden={!on}>{children}</div> : children}
    </section>
  );
}

function Existing({ recent, busy, onChoose, onRecent }: { recent: Project[]; busy: boolean; onChoose: () => void; onRecent?: (path: string) => void }) {
  return (
    <>
      <Flow steps={[t("Document map"), t("Discovery if docs are missing"), t("Setup")]} />
      {recent.length > 0 && onRecent && (
        <ul className="flex flex-col">
          <li className="pb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">{t("Recent on this Mac")}</li>
          {recent.slice(0, 3).map((p) => (
            <li key={p.path}>
              <button onClick={() => onRecent(p.path)} className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.5 text-left hover:bg-hover">
                <FolderGit2 size={14} className="text-ink-3" />
                <span className="font-mono text-sm font-medium">{p.name}</span>
                <span className="truncate font-mono text-xs text-ink-3">{p.path}</span>
                <span className="flex-1" />
                <ChevronRight size={13} className="text-ink-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="flex-1" />
      <div className="flex justify-end">
        <button onClick={onChoose} disabled={busy} className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong disabled:opacity-50">
          {t("Choose folder…")} <Folder size={15} />
        </button>
      </div>
    </>
  );
}

function NewProject({ api, busy, onCreate }: { api: DiscoveryApi; busy: boolean; onCreate: (parent: string, name: string, git: boolean) => void }) {
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [git, setGit] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const fail = (e: unknown) => setProblem(String(e));
  useEffect(() => {
    api.projectsDir().then(setParent, fail);
  }, [api]);
  const change = () => api.pickFolder().then((p) => p && setParent(p), fail);
  const valid = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name.trim()) && parent !== "";
  return (
    <>
      <Flow steps={[t("Your idea"), t("Research"), t("MVP, stack, model, rules"), t("Plan")]} />
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-ink-2">{t("Project name")}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="vetbook" className="h-9 rounded-lg border border-line bg-subtle px-3 font-mono text-sm outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-primary/50" />
      </label>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-ink-2">{t("Folder")}</span>
        <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-subtle pr-1.5 pl-3">
          <span className="flex-1 truncate font-mono text-sm">{parent ? `${parent}/${name.trim() || "…"}` : t("Choose where it goes")}</span>
          <button onClick={() => void change()} className="h-[26px] rounded-md border border-line bg-surface px-2.5 text-xs font-medium">{t("Change…")}</button>
        </div>
      </div>
      {problem && <p role="alert" className="text-xs text-bad">{problem}</p>}
      <label className="flex items-center gap-2 text-xs text-ink-2">
        <input type="checkbox" checked={git} onChange={(e) => setGit(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        {t("Run git init. No remote, nothing is pushed.")}
      </label>
      <div className="flex justify-end">
        <button onClick={() => onCreate(parent, name.trim(), git)} disabled={!valid || busy} className="studio-project-submit flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground disabled:opacity-50">
          {t("Create and start discovery")} {busy ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <ArrowRight size={16} />}
        </button>
      </div>
    </>
  );
}

interface StartProjectProps {
  api: DiscoveryApi;
  title: string;
  eyebrow?: string;
  recent?: Project[];
  busy: boolean;
  error: string | null;
  /** Pick a repository on this Mac with the native picker. */
  onChoose: () => void;
  onRecent?: (path: string) => void;
  /** Create the folder of a new project; the caller opens it and starts the discovery. */
  onCreate: (parent: string, name: string, git: boolean) => void;
  /** What goes under the cards: the import option and the way out. */
  children?: ReactNode;
  /** The standalone Graphite page opens with the new project form expanded. */
  onBack?: () => void;
}

/** Open a project you have, or start a new one from an idea. Both lead to the discovery when docs are missing. */
export function StartProject({ api, title, eyebrow, recent = [], busy, error, onChoose, onRecent, onCreate, children, onBack }: StartProjectProps) {
  const [choice, setChoice] = useState<Choice>(() => onBack ? "new" : "existing");
  return (
    <section className={onBack ? "studio-project-layout" : "flex w-full max-w-[900px] flex-col gap-5"}>
      <header className="flex flex-col gap-2">
        {(eyebrow || onBack) && <span className="text-xs font-semibold text-primary-text">{eyebrow ?? t("New project")}</span>}
        <h1 className="text-[28px] font-semibold">{title}</h1>
        <p className="text-base leading-5 text-ink-2">{t("Bring a repository you already have, or start from an idea. Either way Studio checks what is written down and helps you fill the gaps.")}</p>
        {onBack && <button type="button" onClick={onBack} className="studio-project-back">{t("Back")}</button>}
      </header>
      {!onBack && error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <div className={onBack ? "studio-project-options" : "flex flex-col gap-4 md:flex-row"}>
        {onBack && error && <p role="alert" className="studio-project-error">{error}</p>}
        <ChoiceCard compact={!!onBack} id="existing" choice={choice} onPick={setChoice} icon={FolderOpen} title={t("Open a project I have")} about={t("A git repository on this Mac. Studio maps every document in it first.")}>
          <Existing recent={recent} busy={busy} onChoose={onChoose} onRecent={onRecent} />
        </ChoiceCard>
        <ChoiceCard compact={!!onBack} id="new" choice={choice} onPick={setChoice} icon={Sparkles} title={t("Start a new project from an idea")} about={t("No code yet. Studio creates the folder and the PM runs the discovery with you.")}>
          <NewProject api={api} busy={busy} onCreate={onCreate} />
        </ChoiceCard>
      </div>
      {children}
    </section>
  );
}
