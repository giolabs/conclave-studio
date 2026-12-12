import { ArrowRight, Check, Download, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { FRAMEWORKS, type SetupApi, answersFrom } from "../../lib/setup";
import type { Board, InitPreview, RepoInfo, ToolCheck } from "../../lib/types";
import { useFrameworkInstall } from "./FrameworkInstall";
import { Preview, SetupStepper } from "./parts";
import { type Answers, Done, Folders, Framework, LanguageTeam, Research, Review, Scan } from "./steps";
import { t } from "../../lib/i18n";

/** The repository, the answers and their live preview. Every change is previewed by the backend. */
function useAnswers(api: SetupApi) {
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [defaults, setDefaults] = useState<Answers | null>(null);
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [preview, setPreview] = useState<InitPreview | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e));
  const rescan = () => api.inspect().then(setInfo, fail);
  useEffect(() => {
    api.inspect().then(setInfo, fail);
    api.preview({}).then((p) => {
      setPreview(p);
      setDefaults(answersFrom(p.config));
      setAnswers(answersFrom(p.config));
    }, fail);
  }, [api]);
  useEffect(() => {
    if (!answers) return;
    const timer = setTimeout(() => {
      api.preview(answers).then(
        (p) => (setPreview(p), setInvalid(null)),
        (e: unknown) => setInvalid(String(e)),
      );
    }, 120);
    return () => clearTimeout(timer);
  }, [api, answers]);
  const set = (change: Partial<Answers>) => setAnswers((a) => (a ? { ...a, ...change } : a));
  const reset = () => defaults && setAnswers({ ...defaults, framework: answers?.framework ?? defaults.framework });
  return { info, answers, preview, invalid, error, setError, set, reset, rescan };
}

const TITLES = [t("Set up conclave in {0}"), t("Which SDD framework does this repo use?"), t("Language and team"), t("Where should documents live?"), t("Where may bots research?"), t("Review and set up"), t("{0} is ready")];
const SUBTITLES = [
  t("I looked at the repository before asking anything. Check what I found, then answer five short questions. Nothing is written until you confirm on the last step."),
  t("conclave writes specs where your framework expects them and exports to its format. If the repo has none yet, Studio can install one for you."),
  t("Pick the language bots write prose in, and whether decisions need approval from a team."),
  t("Folders are relative to the repo root. The prefix starts each document id, like ADR-0001."),
  t("Before a bot writes an ADR or a spec it checks facts. It only looks in the sources you allow here. You can change this later in .conclave/config.toml."),
  t("This is everything conclave will write. Change any answer, or set up now."),
  t("conclave is set up. Your bots can start on the first idea."),
];

interface SetupWizardProps {
  api: SetupApi;
  repo: string;
  /** Leave the wizard for the board, optionally going straight to an idea or the tour. */
  onDone: (board: Board, next?: "idea" | "tour") => void;
  /** Inside first-launch onboarding: setting up hands the board straight back, with no done step, and step 1 can go back. */
  embedded?: { onBack: () => void };
}

function useWizard(api: SetupApi, onSet?: (board: Board) => void) {
  const state = useAnswers(api);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [board, setBoard] = useState<Board | null>(null);
  const [busy, setBusy] = useState(false);
  const [tools, setTools] = useState<ToolCheck[]>([]);
  useEffect(() => {
    api.tools().then(setTools, () => setTools([]));
  }, [api]);
  const { info, answers } = state;
  const missing = Boolean(info && answers && answers.framework !== "none" && answers.framework !== info.framework);
  const framework = useFrameworkInstall(api, missing && answers ? answers.framework : null);
  const go = (to: number) => {
    setStep(to);
    setReached((r) => Math.max(r, to));
  };
  const setUp = async () => {
    if (!answers) return;
    setBusy(true);
    state.setError(null);
    try {
      const board = await api.init(answers);
      if (onSet) return onSet(board);
      setBoard(board);
      setStep(6);
    } catch (e) {
      state.setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const next = async () => {
    if (step === 5) return setUp();
    if (step === 1 && missing) {
      if (!(await framework.run())) return;
      await state.rescan();
    }
    go(step + 1);
  };
  return { ...state, step, reached, board, busy, tools, missing, framework, go, next };
}

type Wizard = ReturnType<typeof useWizard>;

function primaryLabel(w: Wizard): string {
  const name = FRAMEWORKS.find((f) => f.id === w.answers?.framework)?.name ?? "";
  if (w.step === 0) return t("Start");
  if (w.step === 1 && w.missing) return w.framework.install.state === "running" ? t("Installing…") : t("Install {0} and continue", name);
  if (w.step === 5) return w.busy ? t("Setting up…") : t("Set up conclave");
  return t("Continue");
}

function Actions({ w, onBoard, onLeave }: { w: Wizard; onBoard: () => void; onLeave?: () => void }) {
  if (w.step === 6) {
    return (
      <>
        <span className="flex-1" />
        <Primary onClick={onBoard} label={t("Open the board")} />
      </>
    );
  }
  const install = w.framework.install;
  const blocked = w.busy || install.state === "running" || (w.step === 1 && w.missing && !install.method) || (w.step >= 3 && Boolean(w.invalid));
  return (
    <>
      {(w.step > 0 || onLeave) && <button onClick={() => (w.step > 0 ? w.go(w.step - 1) : onLeave?.())} disabled={install.state === "running"} className="h-10 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong disabled:opacity-50">{t("Back")}</button>}
      <span className="flex-1" />
      {w.step === 0 && <button onClick={() => w.go(5)} className="h-10 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong">{t("Use defaults")}</button>}
      {w.step === 1 && install.state === "running" && <button onClick={() => w.framework.stop()} className="h-10 px-3 text-base font-medium text-ink-2">{t("Stop")}</button>}
      <Primary onClick={() => void w.next()} disabled={blocked} label={primaryLabel(w)} icon={w.step === 1 && w.missing ? "install" : w.step === 5 ? "check" : "next"} />
    </>
  );
}

function Primary({ onClick, label, disabled = false, icon = "next" }: { onClick: () => void; label: string; disabled?: boolean; icon?: "next" | "install" | "check" }) {
  const Icon = disabled && label.endsWith("…") ? LoaderCircle : icon === "install" ? Download : icon === "check" ? Check : ArrowRight;
  return (
    <button onClick={onClick} disabled={disabled} className="flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground disabled:opacity-50">
      {label} <Icon size={16} className={Icon === LoaderCircle ? "motion-safe:animate-spin" : ""} />
    </button>
  );
}

function StepBody({ w, onDone }: { w: Wizard; onDone: SetupWizardProps["onDone"] }) {
  const { info, answers, set, preview, board } = w;
  if (!info || !answers) return null;
  switch (w.step) {
    case 0: return <Scan info={info} onRescan={() => void w.rescan()} />;
    case 1: return <Framework info={info} answers={answers} set={set} install={w.framework.install} onChoose={w.framework.choose} onTerminal={w.framework.terminal} />;
    case 2: return <LanguageTeam answers={answers} set={set} />;
    case 3: return <Folders answers={answers} set={set} preview={preview} error={w.invalid} onReset={w.reset} />;
    case 4: return <Research answers={answers} set={set} gh={w.tools.find((tool) => tool.name === "gh")} />;
    case 5: return <Review answers={answers} onEdit={w.go} />;
    default: return board ? <Done preview={preview} onIdea={() => onDone(board, "idea")} onTour={() => onDone(board, "tour")} /> : null;
  }
}

/** `conclave init` in Studio: the terminal wizard's questions, a live preview, and an SDD framework install. */
export function SetupWizard({ api, repo, onDone, embedded }: SetupWizardProps) {
  const w = useWizard(api, embedded ? (board) => onDone(board) : undefined);
  const framework = w.missing ? FRAMEWORKS.find((f) => f.id === w.answers?.framework)?.folder ?? null : null;
  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto" data-tauri-drag-region>
      <div className="flex flex-col items-center gap-7 px-6 py-8">
        <SetupStepper step={w.step} reached={w.board ? -1 : w.reached} onGo={w.go} />
        <div className="flex w-full max-w-[1064px] items-start gap-6">
          <section className="flex min-w-0 flex-1 flex-col gap-[18px]">
            <header className="flex flex-col gap-2">
              {w.step === 0 && <span className="text-xs font-semibold text-primary-text">{t("{0} has no conclave setup yet", repo)}</span>}
              <h1 className="text-2xl font-semibold">{TITLES[w.step].replace("{0}", repo)}</h1>
              <p className="text-base leading-5 text-ink-2">{SUBTITLES[w.step]}</p>
            </header>
            <div className="flex flex-col gap-2.5">
              <StepBody w={w} onDone={onDone} />
            </div>
            {w.error && <p role="alert" className="text-xs text-bad">{w.error}</p>}
            <div className="flex items-center gap-2.5 pt-1.5">
              <Actions w={w} onBoard={() => w.board && onDone(w.board)} onLeave={embedded?.onBack} />
            </div>
          </section>
          <Preview preview={w.preview} step={w.step} done={w.step === 6} extra={framework} />
        </div>
      </div>
    </main>
  );
}
