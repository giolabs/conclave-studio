import { CircleCheck, Copy, FilePen, FileText, Hourglass, Info, LayoutDashboard, Link2, ListChecks, LoaderCircle, Palette, PenTool, Star } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import Markdown from "react-markdown";
import type { BotLive, Bots } from "../../lib/bots";
import { type DesignApi, type DesignBrief, type DesignState, type DesignTool, type DesignTools, type Screen, isUrl } from "../../lib/design";
import { DESIGN_STEP, SCREENS_STEP, STEPS } from "../../lib/discovery";
import { t } from "../../lib/i18n";
import { BotQuestions } from "../BotQuestions";
import { Chip, Header, Page, Panel, Pill, Primary, Secondary } from "./parts";

const MAKES = [
  [t("Design system"), "docs/design/design-system.md", t("Colors, type, spacing and components, light and dark.")],
  [t("Screen map"), "docs/design/architecture.md", t("Every screen from the model and the rules, and how you move between them.")],
  [t("One prompt per screen"), "docs/design/prompts/<screen>.md", t("Layout, states, tokens and real content. Ready to paste anywhere.")],
  [t("Screens"), "docs/design/screens.md", t("Drawn from each prompt with the design system, one at a time.")],
  [t("Flows"), "docs/design/flows/*.md", t("The main journeys as sequence diagrams.")],
];

function Makes() {
  return (
    <Panel icon={ListChecks} title={t("What the Designer will make")} tag={t("You approve each one")}>
      <ol className="flex flex-col gap-1 p-3">
        {MAKES.map(([name, file, about], i) => (
          <li key={file} className="flex flex-col gap-0.5 rounded-md px-2 py-1.5">
            <span className="text-sm font-semibold">{`${i + 1}. ${name}`}</span>
            <code className="font-mono text-xs text-primary-text">{file}</code>
            <span className="text-xs text-ink-3">{about}</span>
          </li>
        ))}
      </ol>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">{t("Design system first, always: no screen starts until you approve it.")}</p>
    </Panel>
  );
}

function ToolCard({ on, icon: Icon, name, detail, badges, onPick }: { on: boolean; icon: typeof Palette; name: string; detail: string; badges?: ReactNode; onPick: () => void }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 ${on ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
      <span className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg ${on ? "bg-primary text-primary-foreground" : "bg-subtle text-ink-2"}`}><Icon size={17} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2"><span className="text-base font-semibold">{name}</span>{badges}</span>
        <span className="text-sm text-ink-2">{detail}</span>
      </span>
      <input type="radio" name="design-tool" aria-label={name} checked={on} onChange={onPick} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
    </label>
  );
}

function ToolCards({ tool, tools, onPick }: { tool: DesignTool; tools: DesignTools | null; onPick: (tool: DesignTool) => void }) {
  const pencil = tools?.pencil_app ? <Pill tone="ok" icon={CircleCheck}>{t("Pencil app found")}</Pill> : tools && <Pill tone="partial" icon={Info}>{t("Pencil not found on this Mac")}</Pill>;
  return (
    <div className="flex flex-col gap-2">
      <ToolCard on={tool === "pencil"} icon={PenTool} name="Pencil" detail={t("A .pen file in this repo. Studio shows each screen and you approve it here.")} badges={<><Pill tone="primary" icon={Star}>{t("Recommended")}</Pill>{pencil}</>} onPick={() => onPick("pencil")} />
      <ToolCard on={tool === "claude-design"} icon={Palette} name="Claude Design" detail={t("The Designer runs /design in your Claude Code. Screens live in claude.ai; Studio keeps the link and the prompts.")} badges={<Pill tone="partial" icon={Info}>{t("Beta · paid Claude plans")}</Pill>} onPick={() => onPick("claude-design")} />
      <ToolCard on={tool === "prompts"} icon={FileText} name={t("Prompts only")} detail={t("No drawing tool. One prompt per screen to paste in v0, Claude Design or any tool.")} onPick={() => onPick("prompts")} />
    </div>
  );
}

const PLATFORMS = [t("Web app"), t("Mobile first"), t("Both")];

/** The brief: where the screens are drawn, the platform, the themes and the references. */
function BriefStep({ api, busy, error, onStart, onSkip }: { api: DesignApi; busy: boolean; error: string | null; onStart: (brief: DesignBrief) => void; onSkip: () => void }) {
  const [tools, setTools] = useState<DesignTools | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tool, setTool] = useState<DesignTool>("pencil");
  const [platform, setPlatform] = useState(PLATFORMS[2]);
  const [dark, setDark] = useState(true);
  const [references, setReferences] = useState("");
  useEffect(() => {
    api.tools().then(setTools, (e: unknown) => setProblem(String(e)));
  }, [api]);
  return (
    <Page step={DESIGN_STEP} side={<Makes />}>
      <Header eyebrow={t("Plan approved · next: design")} title={t("How should the screens be made?")}>
        {t("The Designer bot writes the design system first, then one prompt and one screen per view. Pick where the screens are drawn.")}
      </Header>
      {(error ?? problem) && <p role="alert" className="text-xs text-bad">{error ?? problem}</p>}
      <ToolCards tool={tool} tools={tools} onPick={setTool} />
      <section aria-label={t("Starting point for the Designer")} className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3">
        <span className="text-sm font-semibold">{t("Starting point for the Designer")}</span>
        <div className="flex items-center gap-2"><span className="w-24 text-xs text-ink-2">{t("Platform")}</span>{PLATFORMS.map((p) => <Chip key={p} on={platform === p} label={p} onClick={() => setPlatform(p)} />)}</div>
        <div className="flex items-center gap-2"><span className="w-24 text-xs text-ink-2">{t("Themes")}</span><Chip on={dark} label={t("Light and dark")} onClick={() => setDark(true)} /><Chip on={!dark} label={t("Light only")} onClick={() => setDark(false)} /></div>
        <label className="flex items-center gap-2"><span className="w-24 text-xs text-ink-2">{t("References")}</span>
          <input value={references} onChange={(e) => setReferences(e.target.value)} placeholder={t("Links, a logo or screenshots you like (optional)")} className="h-8 flex-1 rounded-lg border border-line bg-subtle px-2.5 text-sm outline-none placeholder:text-ink-3" />
        </label>
      </section>
      <div className="flex items-center gap-2.5 pt-1">
        <span className="flex-1 text-xs text-ink-3">{tool === "pencil" ? t("Keep Pencil open while the Designer draws.") : t("The Designer runs on Claude Code: questions from Codex don't reach Studio yet.")}</span>
        <Secondary onClick={onSkip} label={t("Skip design")} />
        <Primary onClick={() => onStart({ tool, platform, dark, references })} label={t("Start design")} busy={busy} />
      </div>
    </Page>
  );
}

const TONE: Record<string, "ok" | "primary" | "po" | "idle" | "partial"> = { approved: "ok", drawing: "primary", review: "po", changes: "partial" };
const LABEL: Record<string, string> = { approved: t("Approved"), drawing: t("Drawing…"), review: t("Your review"), changes: t("Changes asked"), waiting: t("Waiting") };

function Thumb({ api, screen }: { api: DesignApi; screen: Screen }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (screen.link?.endsWith(".png")) api.image(screen.link).then(setSrc, () => setSrc(null));
  }, [api, screen.link]);
  if (src) return <img src={src} alt={screen.name} className="h-28 w-full rounded-lg bg-subtle object-cover object-top" />;
  const Icon = screen.status === "drawing" ? LoaderCircle : isUrl(screen.link) ? Palette : Hourglass;
  return <span className="flex h-28 w-full items-center justify-center rounded-lg bg-subtle text-ink-3"><Icon size={18} className={screen.status === "drawing" ? "motion-safe:animate-spin" : ""} /></span>;
}

function Gallery({ api, state, picked, onPick }: { api: DesignApi; state: DesignState; picked: string | null; onPick: (s: Screen) => void }) {
  return (
    <ul aria-label={t("Screens")} className="grid grid-cols-3 gap-2.5">
      {state.screens.map((s) => (
        <li key={s.name}>
          <button onClick={() => onPick(s)} aria-pressed={picked === s.prompt} className={`flex w-full flex-col gap-2 rounded-xl border bg-surface p-2 text-left ${picked === s.prompt ? "border-primary ring-1 ring-primary" : "border-line"}`}>
            <Thumb api={api} screen={s} />
            <span className="flex items-center gap-1.5 px-0.5"><span className="flex-1 truncate text-sm font-semibold">{s.name}</span><Pill tone={TONE[s.status] ?? "idle"}>{LABEL[s.status] ?? s.status}</Pill></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The picked screen's prompt, with Copy, and its Claude Design link when there is one. */
function PromptPanel({ api, screen, onError }: { api: DesignApi; screen: Screen; onError: (e: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setCopied(false);
    api.prompt(screen.prompt).then(setText, (e: unknown) => onError(String(e)));
  }, [api, screen.prompt, onError]);
  const copy = (value: string) => navigator.clipboard.writeText(value).then(() => setCopied(true), (e: unknown) => onError(String(e)));
  return (
    <Panel icon={FileText} title={screen.prompt} tag={t("Prompt")}>
      <div className="prose-doc max-h-[480px] overflow-y-auto px-4 py-3 text-sm">{text === null ? <LoaderCircle size={14} className="motion-safe:animate-spin" /> : <Markdown>{text}</Markdown>}</div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-subtle px-4 py-3">
        <button onClick={() => text && void copy(text)} className="flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-sm font-medium"><Copy size={13} /> {copied ? t("Copied") : t("Copy prompt")}</button>
        {isUrl(screen.link) && <button onClick={() => void copy(screen.link ?? "")} className="flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-sm font-medium"><Link2 size={13} /> {t("Copy Claude Design link")}</button>}
      </div>
    </Panel>
  );
}

function DocPanel({ state }: { state: DesignState }) {
  return (
    <Panel icon={FilePen} title={state.preview?.path ?? t("Nothing written yet")} tag={t("Writing…")}>
      <div className="prose-doc max-h-[560px] overflow-y-auto px-4 py-3 text-sm">
        {state.preview ? <Markdown>{state.preview.text}</Markdown> : <p className="text-xs text-ink-3">{t("The design system appears here as the Designer writes it.")}</p>}
      </div>
    </Panel>
  );
}

function DesignerNow({ designer, onContinue }: { designer: BotLive | undefined; onContinue: () => void }) {
  const idle = !designer || designer.status === "idle";
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5">
      <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--role-ds)] text-2xs font-bold text-white">DS</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{idle ? t("The Designer stopped before the design was done") : designer.action ?? t("Thinking…")}</span>
        <span className="truncate text-xs text-ink-3">{idle ? t("Continue picks up where it left off.") : t("Runs in your own Claude Code")}</span>
      </span>
      {idle ? <Secondary onClick={onContinue} label={t("Continue")} /> : <Pill tone="primary">{t("Live")}</Pill>}
    </div>
  );
}

function headline(state: DesignState): [number, string, string] {
  const approved = state.screens.filter((s) => s.status === "approved").length;
  if (state.screens.length) return [SCREENS_STEP, t("Screens · {0} of {1} approved", approved, state.screens.length), t("Every screen, drawn from its prompt")];
  if (state.system) return [DESIGN_STEP, t("Screen map and prompts"), t("Writing a prompt for every screen")];
  return [DESIGN_STEP, t("Design system"), t("Making the design system")];
}

/** The design while the Designer works: its questions, the screens and the picked prompt. */
function LiveStep({ api, state, bots, error, onContinue, onError }: { api: DesignApi; state: DesignState; bots: Bots; error: string | null; onContinue: () => void; onError: (e: string) => void }) {
  const [picked, setPicked] = useState<Screen | null>(null);
  const designer = bots.designer;
  const [step, eyebrow, title] = headline(state);
  return (
    <Page step={step} side={picked ? <PromptPanel api={api} screen={picked} onError={onError} /> : <DocPanel state={state} />}>
      <Header eyebrow={eyebrow} title={title}>{t("Questions from the Designer show up here. Each document and each screen waits for your approval.")}</Header>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      {state.screens.length > 0 && <Gallery api={api} state={state} picked={picked?.prompt ?? null} onPick={setPicked} />}
      <div className="-mx-6">
        <BotQuestions bots={designer ? { designer } : {}} onError={onError} />
      </div>
      {!designer?.question && <DesignerNow designer={designer} onContinue={onContinue} />}
    </Page>
  );
}

function DoneStep({ state, onBoard }: { state: DesignState; onBoard: () => void }) {
  return (
    <Page step={STEPS.length} side={<DocPanel state={state} />}>
      <Header eyebrow={t("Design finished")} title={t("{0} screens approved", state.screens.length)}>
        {t("The design system, the prompts and the screens are in the repo. Nothing was committed.")}
      </Header>
      {state.open_questions > 0 && <p className="text-sm text-ink-2">{t("Open questions left in the design: {0}", state.open_questions)}</p>}
      <div className="flex justify-end pt-1.5">
        <button onClick={onBoard} className="flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground"><LayoutDashboard size={15} /> {t("Open the board")}</button>
      </div>
    </Page>
  );
}

function useDesignProgress(api: DesignApi, running: boolean) {
  const [state, setState] = useState<DesignState | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!running) return;
    const read = () => api.state().then(setState, (e: unknown) => setError(String(e)));
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [api, running]);
  return { state, error, setError };
}

interface DesignProps {
  api: DesignApi;
  bots: Bots;
  /** A design already started in this repo: skip the brief. */
  started: boolean;
  onStarted: () => void;
  onBoard: () => void;
}

/** The brief, then the Designer's work live, then what it left. */
export function Design({ api, bots, started, onStarted, onBoard }: DesignProps) {
  const [running, setRunning] = useState(started);
  const [busy, setBusy] = useState(false);
  const { state, error, setError } = useDesignProgress(api, running);
  const start = (brief: DesignBrief) => {
    setBusy(true);
    setError(null);
    api.start(brief).then(() => (setRunning(true), onStarted()), (e: unknown) => setError(String(e))).finally(() => setBusy(false));
  };
  const resume = () => api.resume().catch((e: unknown) => setError(String(e)));
  if (!running) return <BriefStep api={api} busy={busy} error={error} onStart={start} onSkip={onBoard} />;
  if (!state) return <Page step={DESIGN_STEP}>{error ? <p role="alert" className="text-xs text-bad">{error}</p> : <LoaderCircle size={16} className="text-ink-3 motion-safe:animate-spin" />}</Page>;
  const idle = !bots.designer || bots.designer.status === "idle";
  if (state.finished && idle) return <DoneStep state={state} onBoard={onBoard} />;
  return <LiveStep api={api} state={state} bots={bots} error={error} onContinue={() => void resume()} onError={setError} />;
}
