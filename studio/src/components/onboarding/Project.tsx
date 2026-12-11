import { Code, FileText, Folder, FolderOpen, GitBranch, type LucideIcon, Settings, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { InitOptions, Project as Remembered, RepoInfo } from "../../lib/types";
import { BackButton, CARD, NextButton, SECONDARY, StatusPill, StepHeader } from "./Frame";
import { plural, t } from "../../lib/i18n";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

const FRAMEWORKS: [string, string][] = [["none", t("None")], ["openspec", "OpenSpec"], ["spec-kit", t("Spec Kit")], ["gsd", "GSD"]];
const LANGS: [string, string][] = [["en", t("English")], ["es", t("Spanish")]];
const MODES: [string, string][] = [["solo", t("Solo")], ["team", t("Team")]];

/** The options `conclave init` starts from for a folder: its detected framework, English, solo. */
export function defaultsFor(info: RepoInfo): InitOptions {
  const known = FRAMEWORKS.some(([value]) => value === info.framework);
  return { lang: "en", framework: known ? info.framework : "none", team_mode: "solo" };
}

function RepoCard({ info, onPick }: { info: RepoInfo; onPick: () => void }) {
  return (
    <div data-testid="repo-card" className={`flex flex-col gap-3.5 p-[18px] ${CARD}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
          <Folder size={20} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-semibold text-ink">{info.name}</span>
          <span className="truncate font-mono text-xs text-ink-3">{info.branch ? `${info.path} · ${info.branch}` : info.path}</span>
        </div>
        <button onClick={onPick} className={SECONDARY}>
          {t("Change…")}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <StatusPill tone={info.is_git ? "ok" : "bad"} icon={info.is_git ? GitBranch : undefined}>
          {info.is_git ? t("Git repository") : t("Not a git repository")}
        </StatusPill>
        {info.stack.length > 0 && (
          <StatusPill tone="idle" icon={Code}>
            {t("Stack: {0}", info.stack.join(", "))}
          </StatusPill>
        )}
        <StatusPill tone={info.initialized ? "ok" : "warn"}>{info.initialized ? "conclave is set up" : t("No conclave setup")}</StatusPill>
      </div>
    </div>
  );
}

const CREATED: [LucideIcon, string, string][] = [
  [Settings, ".conclave/config.toml", t("the settings below")],
  [FileText, "docs/adr/  docs/specs/  docs/ideas/  docs/sprints/", t("where documents live")],
  [Users, ".conclave/team/*.md", "6 bot definitions: PM, TL, BE, FE, DS, QA"],
  [FileText, ".gitignore", t("adds the local index, which is never committed")],
];

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium text-ink-2">
      {label}
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} className="w-full font-normal text-ink [&_select]:h-9">
        {options.map(([key, text]) => (
          <NativeSelectOption key={key} value={key}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}

/** What `conclave init` writes, and the three settings it writes them with. */
function InitPlan({ info, options, onChange }: { info: RepoInfo; options: InitOptions; onChange: (options: InitOptions) => void }) {
  const detected = FRAMEWORKS.map(([key, text]): [string, string] => [key, key === info.framework && key !== "none" ? t("{0} (detected)", text) : text]);
  return (
    <div className={`flex flex-col gap-4 p-[18px] ${CARD}`}>
      <span className="text-sm font-semibold text-ink">{t("conclave init will create")}</span>
      <ul className="flex flex-col gap-2.5">
        {CREATED.map(([Icon, path, note]) => (
          <li key={path} className="flex items-center gap-2.5">
            <Icon size={14} className="shrink-0 text-ink-3" />
            <code className="font-mono text-xs text-ink">{path}</code>
            <span className="truncate text-xs text-ink-3">{note}</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-3 border-t border-line pt-4">
        <Choice label={t("Document language")} value={options.lang} options={LANGS} onChange={(lang) => onChange({ ...options, lang })} />
        <Choice label={t("SDD framework")} value={options.framework} options={detected} onChange={(framework) => onChange({ ...options, framework })} />
        <Choice label={t("Team mode")} value={options.team_mode} options={MODES} onChange={(team_mode) => onChange({ ...options, team_mode })} />
      </div>
    </div>
  );
}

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

function Empty({ onPick }: { onPick: () => void }) {
  return (
    <div className={`flex flex-col items-center gap-3 px-6 py-10 ${CARD}`}>
      <FolderOpen size={28} className="text-ink-3" />
      <p className="text-sm text-ink-2">{t("No repository chosen yet.")}</p>
      <button onClick={onPick} className={SECONDARY}>
        {t("Choose a folder…")}
      </button>
    </div>
  );
}

interface ProjectProps {
  info: RepoInfo | null;
  options: InitOptions;
  onOptions: (options: InitOptions) => void;
  previous: Remembered[];
  importPrevious: boolean;
  onImport: (checked: boolean) => void;
  busy: boolean;
  error: string | null;
  onPick: () => void;
  onBack: () => void;
  onNext: () => void;
}

function Body({ info, options, onOptions, onPick }: Pick<ProjectProps, "info" | "options" | "onOptions" | "onPick">): ReactNode {
  if (!info) return <Empty onPick={onPick} />;
  return (
    <>
      <RepoCard info={info} onPick={onPick} />
      {!info.is_git && <p className="text-xs text-bad">{t("Bots work on branches and pull requests. Run git init in this folder, or choose another one.")}</p>}
      {info.is_git && !info.initialized && <InitPlan info={info} options={options} onChange={onOptions} />}
    </>
  );
}

/** Step 3: choose the repository, see what setting it up writes, and pick the three settings. */
export function Project(props: ProjectProps) {
  const { info, previous, importPrevious, onImport, busy, error, onBack, onNext } = props;
  const others = previous.filter((p) => p.path !== info?.path);
  const label = busy ? t("Opening…") : info && !info.initialized ? t("Initialize and continue") : t("Continue");
  return (
    <section className="flex w-full max-w-[640px] flex-col gap-6">
      <StepHeader title={t("Open your first project")}>{t("Pick the git repository your team will work on. If it has no conclave setup yet, Studio runs conclave init for you after you review what it creates.")}</StepHeader>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <Body {...props} />
      {others.length > 0 && <ImportPrevious previous={others} checked={importPrevious} onChange={onImport} />}
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <span className="flex-1" />
        <NextButton onClick={onNext} disabled={busy || !info?.is_git}>
          {label}
        </NextButton>
      </div>
    </section>
  );
}
