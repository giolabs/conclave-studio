import { Avatar } from "../Avatar";
import { CircleCheck, Pause, Palette, FilePen, FileText, Inbox, Kanban, LayoutDashboard, Lightbulb, ListChecks, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { useApi } from "../../lib/api";
import type { BotLive, Bots } from "../../lib/bots";
import { type Brief, DESIGN_STEP, type DiscoveryApi, type DiscoveryRecovery, type DiscoveryState, type DiscoveryTemplate, PHASES, type Profile, currentStep } from "../../lib/discovery";
import { plural, t } from "../../lib/i18n";
import { BotQuestions } from "../BotQuestions";
import { PermissionLink } from "../inbox/PermissionApproval";
import type { PermissionRequest } from "../../lib/permissions";
import { Recovery, agentName } from "./Recovery";
import { ChooseDiscoveryModels, DiscoveryActivity, DiscoveryBudgetPause } from "./Wizard";
import type { HistoryEntry } from "../../lib/history";
import { Chip, Header, Page, Panel, Pill, Primary, ScoreBar, Secondary } from "./parts";

const KINDS = [t("SaaS B2B"), t("Marketplace"), t("Consumer app"), t("Internal tool"), t("Other")];
const PROFILES: [Profile, string, string][] = [
  ["technical", t("Technical"), t("Asks about architecture, data and patterns")],
  ["somewhat", t("Somewhat"), t("Only the big calls, in plain words")],
  ["not technical", t("Not technical"), t("The PM decides and explains why")],
];
const WRITES = [
  [t("Discovery"), "docs/product/discovery.md", t("Research: competitors, trade-offs, grey zones, growth, must-haves")],
  [t("MVP manifesto"), "docs/product/mvp-manifesto.md", t("What launch day includes, and the metrics")],
  [t("Tech stack"), "docs/product/tech-stack.md", t("Each choice becomes a proposed ADR")],
  [t("Data model"), "docs/product/model.md", t("Entities, relations, indexes")],
  [t("Business rules"), "docs/product/business-logic.md", t("Invariants, states and guardrails for bots")],
  [t("Plan"), "docs/product/scrum.md", t("Epics and sprints")],
];

function PhaseList() {
  return (
    <Panel icon={ListChecks} title={t("What the PM will write")} tag={t("You approve each one")}>
      <ol className="studio-discovery-documents flex flex-col gap-1 p-3">
        {WRITES.map(([name, file, about], i) => (
          <li key={file} className="flex flex-col gap-0.5 rounded-md px-2 py-1.5">
            <span className="text-sm font-semibold">{`${i + 1}. ${name}`}</span>
            <code className="font-mono text-xs text-primary-text">{file}</code>
            <span className="text-xs text-ink-3">{about}</span>
          </li>
        ))}
      </ol>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">{t("The PM asks questions in Studio using the agent selected for Discovery.")}</p>
    </Panel>
  );
}

/** The brief: the idea in the PO's words, the documents' language, the kind of product and how technical to be. */
function IdeaStep({ initial, inputs, busy, error, onStart, session }: { initial?: Brief; inputs: string[]; busy: boolean; error: string | null; onStart: (brief: Brief) => void; session?: Session }) {
  const [idea, setIdea] = useState(initial?.idea ?? "");
  const [lang, setLang] = useState<Brief["lang"]>(initial?.lang ?? "en");
  const [kind, setKind] = useState(initial?.kind ?? KINDS[0]);
  const [profile, setProfile] = useState<Profile>(initial?.profile ?? "somewhat");
  return (
    <Page step={1} side={<PhaseList />} session={session}>
      <Header eyebrow={t("Three quick answers before the PM starts")} title={t("Tell the PM about the idea")}>
        {t("Say it in your own words. The PM reads the files you chose and asks the rest in short rounds.")}
      </Header>
      <label className="flex flex-col gap-2 rounded-[14px] border border-line bg-surface px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><Lightbulb size={14} className="text-primary-text" /> {t("The idea")}</span>
        <textarea className="studio-discovery-idea resize-none rounded-lg border border-line bg-subtle px-3 py-2 text-base leading-6 outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-primary/50" value={idea} onChange={(e) => setIdea(e.target.value)} rows={4} placeholder={t("Who it is for, what it does for them, and why now.")} />
        {inputs.length > 0 && <span className="text-xs text-ink-3">{t("Also reads: {0}", inputs.join(", "))}</span>}
      </label>
      <div className="flex flex-wrap gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-sm font-semibold">{t("Documents in")}</legend>
          <div className="flex gap-1.5">
            <Chip on={lang === "es"} label="Español" onClick={() => setLang("es")} />
            <Chip on={lang === "en"} label="English" onClick={() => setLang("en")} />
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-sm font-semibold">{t("Kind of product")}</legend>
          <div className="flex flex-wrap gap-1.5">{KINDS.map((k) => <Chip key={k} on={kind === k} label={k} onClick={() => setKind(k)} />)}</div>
        </fieldset>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-sm font-semibold">{t("How technical should the questions be?")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {PROFILES.map(([id, name, about]) => (
            <button key={id} type="button" aria-pressed={profile === id} onClick={() => setProfile(id)} className={`flex flex-col gap-1 rounded-xl border px-3 py-2.5 text-left ${profile === id ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
              <span className={`text-sm font-semibold ${profile === id ? "text-primary-text" : ""}`}>{name}</span>
              <span className="text-xs text-ink-2">{about}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="flex-1" />
        <Primary onClick={() => onStart({ idea, kind, profile, lang, inputs })} label={t("Start discovery")} disabled={!idea.trim()} busy={busy} />
      </div>
    </Page>
  );
}

function Tracks({ state, paused = false }: { state: DiscoveryState; paused?: boolean }) {
  return (
    <ul aria-label={t("Research")} className="studio-discovery-tracks overflow-hidden rounded-[14px] border border-line bg-surface">
      {state.tracks.map((track, i) => (
        <li key={track.heading} className={`flex items-center gap-3 px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
          {track.done ? <CircleCheck size={15} className="text-ok" /> : paused ? <Pause size={15} className="text-ink-3" /> : <LoaderCircle size={15} className="text-primary-text motion-safe:animate-spin" />}
          <span className="flex-1 text-sm font-medium">{t(track.heading)}</span>
          <Pill tone={track.done ? "ok" : paused ? "idle" : "primary"}>{track.done ? t("Written") : paused ? t("Paused") : t("Researching")}</Pill>
        </li>
      ))}
    </ul>
  );
}

function PmNow({ pm, onContinue, runtime }: { pm: BotLive | undefined; onContinue: () => void; runtime?: string }) {
  const idle = !pm || pm.status === "idle" || pm.status === "blocked";
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5">
      <Avatar role="pm" size={26} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{idle ? t("The PM stopped before the plan was done") : pm.action ?? t("Thinking…")}</span>
        <span className="truncate text-xs text-ink-3">{idle ? t("Continue picks up where it left off.") : runtime ?? t("Runs in your own Claude Code")}</span>
      </span>
      {idle ? <Secondary onClick={onContinue} label={t("Continue")} /> : <Pill tone="primary">{t("Live")}</Pill>}
    </div>
  );
}

function DocPreview({ state, reviewing = false, paused = false, currentFile }: { state: DiscoveryState; reviewing?: boolean; paused?: boolean; currentFile?: string }) {
  return (
    <Panel icon={FilePen} title={state.preview?.path ?? t("Nothing written yet")} tag={paused ? t("Paused") : reviewing ? t("Ready for review") : state.finished ? t("Done") : state.preview && currentFile !== state.preview.path ? t("Last saved draft") : t("Writing…")}>
      <div className="studio-discovery-preview prose-doc max-h-[560px] overflow-y-auto px-4 py-3 text-sm">
        {state.preview ? <Markdown>{state.preview.text}</Markdown> : <p className="text-xs text-ink-3">{t("The first document appears here as the PM writes it.")}</p>}
      </div>
    </Panel>
  );
}

const EYEBROWS = [t("The PM is researching"), t("MVP manifesto"), t("Tech stack"), t("Data model"), t("Business rules"), t("Plan")];

type Session = { path: string; written: number; total: number; runtime?: string };

function phaseUnderReview(state: DiscoveryState, pm?: BotLive): number {
  const questions = pm?.question?.questions ?? [];
  return state.phases.findIndex(({ file, written }) => {
    const filename = file.split("/").pop() ?? file;
    return written && questions.some(({ header, question }) =>
      (header.toLowerCase() === "review" || header.toLowerCase() === t("Review").toLowerCase()) && question.includes(filename)
    );
  });
}

/** The discovery while the PM works: research, its questions, and the document it writes. */
function LiveStep({ state, bots, error, onContinue, onError, session, recovery, history, onPause, questionFocus, onPermission }: {
  state: DiscoveryState; bots: Bots; error: string | null; onContinue: () => void; onError: (e: string) => void; session?: Session;
  recovery?: DiscoveryRecovery; history: HistoryEntry[]; onPause: () => void; questionFocus?: number; onPermission?: (request: PermissionRequest) => void;
}) {
  const pm = bots.pm;
  const questionRegion = useRef<HTMLDivElement>(null);
  const request = pm?.question?.requestId;
  useEffect(() => {
    if (request) questionRegion.current?.focus();
  }, [request, questionFocus]);
  const review = phaseUnderReview(state, pm);
  const next = Math.min(currentStep(state) - 2, PHASES.length - 1);
  // A research draft can exist while the PM is still collecting the remaining sections.
  const researching = next === 1 && state.tracks.some(({ done }) => done) && state.tracks.some(({ done }) => !done);
  const phase = review >= 0 ? review : researching ? 0 : next;
  const title = review >= 0 ? t("Review {0}", WRITES[phase][0]) : phase === 0 ? t("Looking at the market") : t("Preparing {0}", WRITES[phase][0]);
  return (
    <Page step={phase + 2} side={<DocPreview state={state} reviewing={review >= 0} currentFile={state.phases[phase].file} />} session={session}>
      <Header eyebrow={EYEBROWS[phase]} title={title}>
        {t("Questions from the PM show up here. Every document waits for your approval before the next one starts.")}
      </Header>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      {phase === 0 && <Tracks state={state} />}
      {recovery?.budget.waiting_for_user && <p role="status" className="discovery-wizard-notice">{t("The clock is paused while Discovery waits for your response.")}</p>}
      <PermissionLink role="pm" live={pm} onPermission={onPermission} />
      {pm?.question && <div ref={questionRegion} tabIndex={-1} aria-label={t("Discovery questionnaire")} className="studio-discovery-questions -mx-6">
        <BotQuestions bots={{ pm }} onError={onError} discoveryPath={session?.path ?? "discovery"} />
      </div>}
      {!pm?.question && (!recovery || !pm || pm.status === "blocked" || pm.status === "idle") && <PmNow pm={pm} onContinue={onContinue} runtime={session?.runtime} />}
      {recovery && <DiscoveryActivity history={history} bots={bots} recovery={recovery} onPause={onPause} />}
      {state.proposed_adrs.length > 0 && (
        <p className="flex items-center gap-2 text-xs text-ink-2">
          <FileText size={13} /> {t("Proposed ADRs: {0}", state.proposed_adrs.join(", "))}
        </p>
      )}
      <p className="flex items-center gap-2.5 rounded-lg bg-subtle px-3 py-2.5 text-xs leading-5 text-ink-2">
        <ShieldCheck size={15} className="shrink-0" />
        {t("Grey zones are not decided for you: they stay as open questions in the documents until you answer them.")}
      </p>
    </Page>
  );
}

function Count({ n, label, detail }: { n: number | string; label: string; detail: string }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3">
      <span className="flex items-end gap-1.5"><span className="text-xl font-bold">{n}</span><span className="text-sm font-medium">{label}</span></span>
      <span className="text-xs text-ink-3">{detail}</span>
    </div>
  );
}

/** What the discovery left in the repo, and what to do next. */
function DoneStep({ state, onBoard, onInbox, onDesign, onRoadmap, session }: { state: DiscoveryState; onBoard: () => void; onInbox: () => void; onDesign: () => void; onRoadmap?: () => void; session?: Session }) {
  return (
    <Page step={DESIGN_STEP} side={<DocPreview state={state} />} session={session}>
      <Header eyebrow={t("Discovery finished")} title={t("Ready to plan")}>
        {t("Everything the team needs is now in the repo, in files you can read and change. Nothing was committed.")}
      </Header>
      <section className="studio-discovery-summary overflow-hidden rounded-[14px] border border-line bg-surface">
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span className="text-xl font-bold">{t("{0} of {1}", state.phases.length, state.phases.length)}</span>
          <ScoreBar states={state.phases.map(() => "done")} />
          <Pill tone="ok" icon={CircleCheck}>{t("Ready")}</Pill>
        </div>
        <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
          <Count n={state.phases.length} label={t("product docs")} detail="docs/product/" />
          <Count n={state.idea ? 1 : 0} label={t("idea")} detail={state.idea ?? "—"} />
          <Count n={state.proposed_adrs.length} label={t("ADRs proposed")} detail={t("need your accept")} />
        </div>
        <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
          <Count n={state.epics} label={t("epics")} detail="scrum.md" />
          <Count n={state.sprints} label={t("sprints")} detail="scrum.md" />
          <Count n={state.open_questions} label={t("open questions")} detail={t("block accept")} />
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2.5 pt-1.5">
        <span className="flex-1" />
        {state.proposed_adrs.length > 0 && (
          <button onClick={onInbox} className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong">
            <Inbox size={15} /> {plural(state.proposed_adrs.length, "Review {0} ADR", "Review {0} ADRs")}
          </button>
        )}
        <button onClick={onBoard} className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong">
          <LayoutDashboard size={15} /> {t("Open the board")}
        </button>
        {onRoadmap && <Primary onClick={onRoadmap} label={t("Open roadmap")} />}
        <button onClick={onDesign} className={onRoadmap
          ? "flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong"
          : "studio-discovery-primary flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground"}>
          <Palette size={15} /> {t("Design the screens")}
        </button>
      </div>
    </Page>
  );
}

/** The discovery's progress, read again every few seconds while it runs. */
function useProgress(api: DiscoveryApi, running: boolean, projectPath?: string, pm?: BotLive) {
  const [state, setState] = useState<DiscoveryState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<DiscoveryRecovery>();
  useEffect(() => {
    if (!running) return;
    let closed = false;
    let pending = false;
    const read = async () => {
      if (pending) return;
      pending = true;
      try {
        const [current, availability] = await Promise.all([api.state(), api.availability?.()]);
        if (!closed) {
          setState(current);
          setRecovery(availability);
          setError(null);
        }
      } catch (error) {
        if (!closed) setError(String(error));
      } finally {
        pending = false;
      }
    };
    void read();
    const timer = setInterval(read, 1000);
    return () => {
      closed = true;
      clearInterval(timer);
    };
  }, [api, running, projectPath, pm?.question, pm?.status]);
  return { state, error, recovery, setRecovery };
}

interface DiscoveryProps {
  api: DiscoveryApi;
  projectPath?: string;
  bots: Bots;
  history?: HistoryEntry[];
  questionFocus?: number;
  onPermission?: (request: PermissionRequest) => void;
  /** A discovery already started in this repo: skip the brief. */
  started: boolean;
  /** Files the PO chose on the map to give the PM. */
  inputs: string[];
  onStarted: () => void;
  onBoard: () => void;
  onInbox: () => void;
  onRoadmap?: () => void;
  /** Go on to the design phase with the Designer. */
  onDesign: () => void;
}

/** Idea, then the PM's discovery live, then what it left. */
export function Discovery({ api, projectPath, bots, history = [], questionFocus, started, inputs, onStarted, onBoard, onInbox, onDesign, onRoadmap, onPermission }: DiscoveryProps) {
  const studio = useApi();
  const [running, setRunning] = useState(started);
  const [draft, setDraft] = useState<Brief>();
  const [editingIdea, setEditingIdea] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionError, setError] = useState<string | null>(null);
  const { state, error: pollError, recovery, setRecovery } = useProgress(api, running, projectPath, bots.pm);
  const error = actionError ?? pollError;
  const session = projectPath ? {
    path: projectPath,
    written: state?.phases.filter(({ written }) => written).length ?? 0,
    total: PHASES.length,
    runtime: recovery ? t("Runs in your own {0}", agentName(recovery.runtime)) : undefined,
  } : undefined;
  const start = (brief: Brief, template?: DiscoveryTemplate) => {
    setBusy(true);
    setError(null);
    (template ? api.start(brief, template) : api.start(brief)).then(
      () => (setRunning(true), onStarted()),
      (e: unknown) => setError(String(e)),
    ).finally(() => setBusy(false));
  };
  const resume = () => {
    setError(null);
    const task = recovery?.has_brief && api.recover
      ? api.recover(recovery.runtime)
      : studio.continueBot("pm", "Continue the discovery where you left off.");
    return task.catch((e: unknown) => setError(t(String(e))));
  };
  if (!running && draft && !editingIdea) return <ChooseDiscoveryModels
    session={session} busy={busy} error={error} onBack={() => setEditingIdea(true)}
    onStart={(template) => start(draft, template)}
  />;
  if (!running) return <IdeaStep initial={draft} session={session} inputs={inputs} busy={busy} error={error}
    onStart={api.extendTime ? (brief) => { setDraft(brief); setEditingIdea(false); } : start} />;
  if (!state) return <Page step={2} session={session}>{error ? <p role="alert" className="text-xs text-bad">{error}</p> : <Kanban size={16} className="text-ink-3" />}</Page>;
  if (recovery?.budget.hold && api.extendTime && api.recover) {
    const extend = api.extendTime;
    const recover = api.recover;
    return <DiscoveryBudgetPause
      session={session} step={Math.min(currentStep(state), DESIGN_STEP - 1)} budget={recovery.budget}
      preview={<DocPreview state={state} paused />} busy={busy} error={error}
      extend={() => {
        setBusy(true);
        setError(null);
        void extend().then(() => recover(recovery.runtime))
          .catch((e: unknown) => setError(t(String(e))))
          .finally(() => setBusy(false));
      }}
    />;
  }
  if (recovery?.paused && api.checkAgents && api.recover) {
    const check = api.checkAgents;
    const recover = api.recover;
    const next = Math.min(currentStep(state), DESIGN_STEP - 1);
    const step = next === 3 && state.tracks.some(({ done }) => !done) ? 2 : next;
    return <Recovery
      key={`${recovery.runtime}:${recovery.paused}`} recovery={recovery} state={state} step={step}
      session={session} inputs={inputs} tracks={step === 2 && <Tracks state={state} paused />}
      preview={<DocPreview state={state} paused />}
      check={async (runtime) => setRecovery(await check(runtime))}
      resume={async (runtime, brief) => {
        await recover(runtime, brief);
        setRecovery(await api.availability?.());
      }}
    />;
  }
  const pmIdle = !bots.pm || bots.pm.status === "idle";
  if (state.finished && pmIdle) return <DoneStep session={session} state={state} onBoard={onBoard} onInbox={onInbox} onDesign={onDesign} onRoadmap={onRoadmap} />;
  return <LiveStep session={session} state={state} bots={bots} error={error} onContinue={() => void resume()} onError={setError}
    recovery={recovery} history={history} questionFocus={questionFocus} onPermission={onPermission} onPause={() => void studio.setPaused("pm", bots.pm?.status !== "paused").catch((e: unknown) => setError(t(String(e))))}
  />;
}

