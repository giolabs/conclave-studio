import { Bot, BookOpen, ClipboardList, Code, Compass, FileText, Folder, FolderGit2, GitBranch, GitPullRequest, Globe, Info, Kanban, Languages, Layers, Lightbulb, ListChecks, type LucideIcon, RotateCcw, ScanSearch, Search, TriangleAlert, User, Users } from "lucide-react";
import type { ReactNode } from "react";
import { FRAMEWORKS, KINDS, type Kind, SOURCES } from "../../lib/setup";
import type { InitOptions, InitPreview, RepoInfo, ToolCheck } from "../../lib/types";
import { StatusPill } from "../onboarding/Frame";
import { type Install, InstallPanel } from "./FrameworkInstall";
import { Note, OptionCard } from "./parts";
import { plural, t } from "../../lib/i18n";

export type Answers = Required<InitOptions>;
export type SetAnswers = (change: Partial<Answers>) => void;

const CARD = "overflow-hidden rounded-xl border border-line bg-surface";

function FoundRow({ icon: Icon, label, value, pill }: { icon: LucideIcon; label: string; value: string; pill: ReactNode }) {
  return (
    <li className="flex items-center gap-3 border-t border-line px-4 py-2.5">
      <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-2"><Icon size={15} /></span>
      <span className="w-32 shrink-0 text-sm font-medium text-ink-2">{label}</span>
      <code className="min-w-0 flex-1 truncate text-right font-mono text-xs">{value}</code>
      {pill}
    </li>
  );
}

function frameworkName(id: string): string {
  if (id === "multiple") return t("more than one");
  const known = FRAMEWORKS.find((f) => f.id === id);
  return known && id !== "none" ? `${known.name} (${known.folder})` : t("None found");
}

/** Step 1: what the repository already has, before any question. */
export function Scan({ info, onRescan }: { info: RepoInfo; onRescan: () => void }) {
  const ok = (text: string) => <StatusPill tone="ok">{text}</StatusPill>;
  const idle = (text: string) => <StatusPill tone="idle">{text}</StatusPill>;
  return (
    <>
      <section aria-label={t("What I found")} className={CARD}>
        <header className="flex items-center gap-2 px-4 py-3">
          <ScanSearch size={15} className="text-primary-text" />
          <span className="flex-1 text-sm font-semibold">{t("What I found")}</span>
          <button onClick={onRescan} className="text-sm font-medium text-primary-text">{t("Rescan")}</button>
        </header>
        <ul>
          <FoundRow icon={FolderGit2} label={t("Repository")} value={info.branch ? `${info.path} · ${info.branch}` : info.path} pill={info.is_git ? ok(t("Git repository")) : <StatusPill tone="bad">{t("Not a git repository")}</StatusPill>} />
          <FoundRow icon={Code} label={t("Stack")} value={info.stack.join(", ") || "—"} pill={info.stack.length ? ok(t("Detected")) : idle(t("Not detected"))} />
          <FoundRow icon={Layers} label={t("SDD framework")} value={frameworkName(info.framework)} pill={info.framework === "multiple" ? <StatusPill tone="warn">{t("Pick one")}</StatusPill> : info.framework === "none" ? idle(t("None")) : ok(t("Detected"))} />
          <FoundRow icon={Bot} label={t("Agent harness")} value={info.harness.join(", ") || "—"} pill={info.harness.length ? ok(t("Found")) : idle(t("None"))} />
        </ul>
      </section>
      <Note icon={Info}>{t("Setting up writes .conclave/config.toml, adds the local memory to .gitignore, creates the doc folders and a team of six bots. Nothing is committed.")}</Note>
      {info.framework === "multiple" && <Note icon={TriangleAlert} warn>{t("This repo has more than one SDD framework (openspec/, .specify/, .planning/). The next step asks you to pick one.")}</Note>}
    </>
  );
}

const FRAMEWORK_ICONS: Record<string, LucideIcon> = { openspec: Layers, "spec-kit": ClipboardList, gsd: ListChecks, none: FileText };

interface FrameworkProps {
  info: RepoInfo;
  answers: Answers;
  set: SetAnswers;
  install: Install;
  onChoose: (method: string) => void;
  onTerminal: () => void;
}

/** Step 2: the framework, with an install when the repository does not have it yet. */
export function Framework({ info, answers, set, install, onChoose, onTerminal }: FrameworkProps) {
  const busy = install.state === "running";
  return (
    <>
      {FRAMEWORKS.map((f) => {
        const here = f.id !== "none" && f.id === info.framework;
        const badge = here ? <StatusPill tone="ok">{t("Detected")}</StatusPill> : f.id !== "none" ? <StatusPill tone="idle">{t("Not set up")}</StatusPill> : null;
        return (
          <OptionCard key={f.id} type="radio" name="framework" checked={answers.framework === f.id} onChange={() => !busy && set({ framework: f.id })} icon={FRAMEWORK_ICONS[f.id]} title={f.name} about={f.about} path={f.folder} badges={badge}>
            {!here && f.id !== "none" && <InstallPanel install={install} onChoose={onChoose} onTerminal={onTerminal} />}
          </OptionCard>
        );
      })}
      <Note icon={Info}>{t("You can still export to another framework later with conclave export.")}</Note>
    </>
  );
}

/** Step 3: the prose language and whether decisions need a team's approval. */
export function LanguageTeam({ answers, set }: { answers: Answers; set: SetAnswers }) {
  const langs: [string, string][] = [["en", "English"], ["es", "Español"]];
  return (
    <>
      <span className="text-xs font-semibold text-ink-2">{t("Prose language")}</span>
      <div role="radiogroup" aria-label={t("Prose language")} className="flex w-fit gap-0.5 rounded-full border border-line bg-subtle p-[3px]">
        {langs.map(([id, name]) => (
          <button key={id} role="radio" aria-checked={answers.lang === id} onClick={() => set({ lang: id })} className={`flex h-8 items-center gap-1.5 rounded-full px-[18px] text-sm ${answers.lang === id ? "border border-line-strong bg-surface font-semibold text-ink" : "font-medium text-ink-2"}`}>
            {answers.lang === id && <Languages size={13} className="text-primary-text" />} {name}
          </button>
        ))}
      </div>
      <p className="text-xs text-ink-3">{t("Headings stay in English so OpenSpec and Spec Kit can parse them. Only the prose changes.")}</p>
      <span className="pt-2 text-xs font-semibold text-ink-2">{t("Who uses conclave in this repo?")}</span>
      <div className="grid grid-cols-2 gap-2.5">
        <OptionCard type="radio" name="team" checked={answers.team_mode === "solo"} onChange={() => set({ team_mode: "solo" })} icon={User} title={t("Just me")} about={t("You decide. Bots never ask who approves.")} />
        <OptionCard type="radio" name="team" checked={answers.team_mode === "team"} onChange={() => set({ team_mode: "team" })} icon={Users} title={t("A team")} about={t("Deciders are named and approval goes through a PR.")} />
      </div>
      <Note icon={GitPullRequest}>{t("Bots read this setting: in team mode they ask who decides and who takes each task, and expect approval through a pull request.")}</Note>
    </>
  );
}

const FIELD = "h-[34px] w-full rounded-lg border border-line-strong bg-surface px-2.5 font-mono text-xs text-ink focus:border-primary focus:outline-none";

function FolderRow({ kind, name, answers, set, preview }: { kind: Kind; name: string; answers: Answers; set: SetAnswers; preview: InitPreview | null }) {
  const dir = answers[`${kind}_dir`];
  const prefix = answers[`${kind}_prefix`];
  const found = preview?.folders.find((f) => f.path === dir.replace(/\/+$/, ""));
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-3.5 py-2 text-left text-sm font-medium">{name}</th>
      <td className="py-2 pr-2.5">
        <input aria-label={t("{0} folder", name)} value={dir} onChange={(e) => set({ [`${kind}_dir`]: e.target.value })} className={FIELD} />
      </td>
      <td className="w-24 py-2 pr-2.5">
        <input aria-label={t("{0} prefix", name)} value={prefix} onChange={(e) => set({ [`${kind}_prefix`]: e.target.value.toUpperCase() })} className={FIELD} />
      </td>
      <td className="w-40 py-2 pr-3.5 font-mono text-[11.5px] text-ink-2">
        {`${prefix}-0001-….md`}
        {found?.exists && <span className="block font-sans text-2xs text-ok">{plural(found.files, "{0} file, kept", "{0} files, kept")}</span>}
      </td>
    </tr>
  );
}

/** Step 4: the four document folders and their id prefixes. */
export function Folders({ answers, set, preview, error, onReset }: { answers: Answers; set: SetAnswers; preview: InitPreview | null; error: string | null; onReset: () => void }) {
  return (
    <>
      <table className={`${CARD} w-full border-separate border-spacing-0`}>
        <thead>
          <tr className="text-left text-xs font-semibold text-ink-3">
            <th className="px-3.5 py-2 font-semibold">{t("Kind")}</th>
            <th className="py-2 font-semibold">{t("Folder")}</th>
            <th className="py-2 font-semibold">{t("ID prefix")}</th>
            <th className="py-2 font-semibold">{t("First file")}</th>
          </tr>
        </thead>
        <tbody>
          {KINDS.map(({ kind, name }) => <FolderRow key={kind} kind={kind} name={name} answers={answers} set={set} preview={preview} />)}
        </tbody>
      </table>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <div className="flex items-center gap-2 text-xs text-ink-3">
        <Info size={14} />
        <span className="flex-1">{t("Folders are relative to the repo root. Files already in them are indexed, never moved or renamed.")}</span>
        <button onClick={onReset} className="flex items-center gap-1 font-medium text-primary-text"><RotateCcw size={13} /> {t("Reset to defaults")}</button>
      </div>
    </>
  );
}

const SOURCE_ICONS: Record<string, LucideIcon> = { docs: BookOpen, web: Globe, repo: FolderGit2, github: GitPullRequest, tracker: Kanban };

/** Step 5: where bots may look things up. */
export function Research({ answers, set, gh }: { answers: Answers; set: SetAnswers; gh: ToolCheck | undefined }) {
  const toggle = (id: string) => set({ sources: answers.sources.includes(id) ? answers.sources.filter((s) => s !== id) : [...answers.sources, id] });
  return (
    <>
      {SOURCES.map((s) => {
        const badge = s.id === "github" && gh ? <StatusPill tone={gh.ok ? "ok" : "warn"}>{gh.ok ? t("Ready") : t("gh not signed in")}</StatusPill> : null;
        return <OptionCard key={s.id} type="checkbox" name={s.id} checked={answers.sources.includes(s.id)} onChange={() => toggle(s.id)} icon={SOURCE_ICONS[s.id]} title={s.name} about={s.about} badges={badge} />;
      })}
      <p className="text-xs text-ink-3">{t("{0} of {1} sources allowed", String(answers.sources.length), String(SOURCES.length))}</p>
    </>
  );
}

/** Step 6: every answer, with a way back to each step. */
export function Review({ answers, onEdit }: { answers: Answers; onEdit: (step: number) => void }) {
  const framework = FRAMEWORKS.find((f) => f.id === answers.framework)?.name ?? answers.framework;
  const sources = SOURCES.filter((s) => answers.sources.includes(s.id)).map((s) => s.name).join(", ") || t("None");
  const rows: [LucideIcon, string, string, number][] = [
    [Layers, t("Framework"), framework, 1],
    [Languages, t("Prose language"), answers.lang === "es" ? t("Spanish, headings in English") : t("English"), 2],
    [Users, t("Who uses it"), answers.team_mode === "team" ? t("A team, approval via PR") : t("Just me"), 2],
    [Folder, t("Folders"), [answers.idea_dir, answers.adr_dir, answers.spec_dir, answers.sprint_dir].join(", "), 3],
    [Search, t("Research"), sources, 4],
    [Bot, t("Bots"), t("6 bots on Claude Code. Change them later in Team settings."), -1],
  ];
  return (
    <>
      <dl className={CARD}>
        {rows.map(([Icon, label, value, step]) => (
          <div key={label} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
            <Icon size={15} className="shrink-0 text-ink-3" />
            <dt className="w-32 shrink-0 text-sm font-medium text-ink-2">{label}</dt>
            <dd className="min-w-0 flex-1 text-sm">{value}</dd>
            {step >= 0 && <button onClick={() => onEdit(step)} aria-label={t("Edit {0}", label)} className="text-sm font-medium text-primary-text">{t("Edit")}</button>}
          </div>
        ))}
      </dl>
      <Note icon={GitBranch}>{t("Nothing is committed. When it is done, review the new files with git status and commit them yourself.")}</Note>
    </>
  );
}

/** After setup: what was written, and where to go next. */
export function Done({ preview, onIdea, onTour }: { preview: InitPreview | null; onIdea: () => void; onTour: () => void }) {
  const kept = preview?.folders.filter((f) => f.exists).length ?? 0;
  const made = (preview?.folders.length ?? 4) - kept;
  const results = [t("Wrote .conclave/config.toml"), t("Added the local memory to .gitignore"), kept ? t("Created {0} folders and kept {1}", String(made), String(kept)) : t("Created {0} folders", String(made)), t("Saved 6 bots to .conclave/team/")];
  const next: [LucideIcon, string, string, () => void][] = [
    [Lightbulb, t("Write your first idea"), t("Bots take it from idea to ADR"), onIdea],
    [Compass, t("Take the tour"), t("Two minutes, every feature"), onTour],
  ];
  return (
    <>
      <ul className={`${CARD} py-1.5`}>
        {results.map((r) => <li key={r} className="flex items-center gap-2.5 px-4 py-2 text-sm"><span className="text-ok">✓</span>{r}</li>)}
      </ul>
      <span className="pt-1 text-xs font-semibold text-ink-2">{t("What next")}</span>
      <div className="grid grid-cols-2 gap-2.5">
        {next.map(([Icon, title, about, go]) => (
          <button key={title} onClick={go} className={`${CARD} flex items-center gap-3 px-3.5 py-3 text-left hover:border-line-strong`}>
            <span className="flex h-[34px] w-[34px] items-center justify-center rounded-lg bg-primary-soft text-primary-text"><Icon size={17} /></span>
            <span className="flex flex-col gap-0.5"><span className="text-sm font-semibold">{title}</span><span className="text-xs text-ink-2">{about}</span></span>
          </button>
        ))}
      </div>
      <Note icon={GitBranch}>{t("The new files are uncommitted. Commit them when you are happy with the setup.")}</Note>
    </>
  );
}
