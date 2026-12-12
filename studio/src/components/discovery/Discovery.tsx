import { Check, CircleCheck, FilePen, FileText, Inbox, Kanban, LayoutDashboard, Lightbulb, ListChecks, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { useApi } from "../../lib/api";
import type { BotLive, Bots } from "../../lib/bots";
import { type Brief, type DiscoveryApi, type DiscoveryState, PHASES, type Profile, STEPS, currentStep } from "../../lib/discovery";
import { plural, t } from "../../lib/i18n";
import { BotQuestions } from "../BotQuestions";
import { Header, Page, Panel, Pill, Primary, ScoreBar, Secondary } from "./parts";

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

function Chip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${on ? "border-primary bg-primary-soft font-semibold text-primary-text" : "border-line-strong bg-surface font-medium"}`}>
      {on && <Check size={12} />} {label}
    </button>
  );
}

function PhaseList() {
  return (
    <Panel icon={ListChecks} title={t("What the PM will write")} tag={t("You approve each one")}>
      <ol className="flex flex-col gap-1 p-3">
        {WRITES.map(([name, file, about], i) => (
          <li key={file} className="flex flex-col gap-0.5 rounded-md px-2 py-1.5">
            <span className="text-sm font-semibold">{`${i + 1}. ${name}`}</span>
            <code className="font-mono text-xs text-primary-text">{file}</code>
            <span className="text-xs text-ink-3">{about}</span>
          </li>
        ))}
      </ol>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3">{t("The PM runs on Claude Code for the discovery: questions from Codex don't reach Studio yet.")}</p>
    </Panel>
  );
}

/** The brief: the idea in the PO's words, the documents' language, the kind of product and how technical to be. */
function IdeaStep({ inputs, busy, error, onStart }: { inputs: string[]; busy: boolean; error: string | null; onStart: (brief: Brief) => void }) {
  const [idea, setIdea] = useState("");
  const [lang, setLang] = useState<Brief["lang"]>("en");
  const [kind, setKind] = useState(KINDS[0]);
  const [profile, setProfile] = useState<Profile>("somewhat");
  return (
    <Page step={1} side={<PhaseList />}>
      <Header eyebrow={t("Three quick answers before the PM starts")} title={t("Tell the PM about the idea")}>
        {t("Say it in your own words. The PM reads the files you chose and asks the rest in short rounds.")}
      </Header>
      <label className="flex flex-col gap-2 rounded-[14px] border border-line bg-surface px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><Lightbulb size={14} className="text-primary-text" /> {t("The idea")}</span>
        <textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={4} placeholder={t("Who it is for, what it does for them, and why now.")} className="resize-none rounded-lg border border-line bg-subtle px-3 py-2 text-base leading-6 outline-none placeholder:text-ink-3" />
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

function Tracks({ state }: { state: DiscoveryState }) {
  return (
    <ul aria-label={t("Research")} className="overflow-hidden rounded-[14px] border border-line bg-surface">
      {state.tracks.map((track, i) => (
        <li key={track.heading} className={`flex items-center gap-3 px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
          {track.done ? <CircleCheck size={15} className="text-ok" /> : <LoaderCircle size={15} className="text-primary-text motion-safe:animate-spin" />}
          <span className="flex-1 text-sm font-medium">{t(track.heading)}</span>
          <Pill tone={track.done ? "ok" : "primary"}>{track.done ? t("Written") : t("Researching")}</Pill>
        </li>
      ))}
    </ul>
  );
}

function PmNow({ pm, onContinue }: { pm: BotLive | undefined; onContinue: () => void }) {
  const idle = !pm || pm.status === "idle";
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5">
      <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[var(--role-pm)] text-2xs font-bold text-white">PM</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{idle ? t("The PM stopped before the plan was done") : pm.action ?? t("Thinking…")}</span>
        <span className="truncate text-xs text-ink-3">{idle ? t("Continue picks up where it left off.") : t("Runs in your own Claude Code")}</span>
      </span>
      {idle ? <Secondary onClick={onContinue} label={t("Continue")} /> : <Pill tone="primary">{t("Live")}</Pill>}
    </div>
  );
}

function DocPreview({ state }: { state: DiscoveryState }) {
  return (
    <Panel icon={FilePen} title={state.preview?.path ?? t("Nothing written yet")} tag={state.finished ? t("Done") : t("Writing…")}>
      <div className="prose-doc max-h-[560px] overflow-y-auto px-4 py-3 text-sm">
        {state.preview ? <Markdown>{state.preview.text}</Markdown> : <p className="text-xs text-ink-3">{t("The first document appears here as the PM writes it.")}</p>}
      </div>
    </Panel>
  );
}

const EYEBROWS = [t("The PM is researching"), t("MVP manifesto"), t("Tech stack"), t("Data model"), t("Business rules"), t("Plan")];

/** The discovery while the PM works: research, its questions, and the document it writes. */
function LiveStep({ state, bots, error, onContinue, onError }: { state: DiscoveryState; bots: Bots; error: string | null; onContinue: () => void; onError: (e: string) => void }) {
  const step = currentStep(state);
  const phase = Math.min(step - 2, PHASES.length - 1);
  const pm = bots.pm;
  return (
    <Page step={step} side={<DocPreview state={state} />}>
      <Header eyebrow={EYEBROWS[phase]} title={phase === 0 ? t("Looking at the market") : t("Writing {0}", state.phases[phase].file)}>
        {t("Questions from the PM show up here. Every document waits for your approval before the next one starts.")}
      </Header>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      {phase === 0 && <Tracks state={state} />}
      <div className="-mx-6">
        <BotQuestions bots={pm ? { pm } : {}} onError={onError} />
      </div>
      {!pm?.question && <PmNow pm={pm} onContinue={onContinue} />}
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
function DoneStep({ state, onBoard, onInbox }: { state: DiscoveryState; onBoard: () => void; onInbox: () => void }) {
  return (
    <Page step={STEPS.length} side={<DocPreview state={state} />}>
      <Header eyebrow={t("Discovery finished")} title={t("Ready to plan")}>
        {t("Everything the team needs is now in the repo, in files you can read and change. Nothing was committed.")}
      </Header>
      <section className="overflow-hidden rounded-[14px] border border-line bg-surface">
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
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="flex-1" />
        {state.proposed_adrs.length > 0 && (
          <button onClick={onInbox} className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-base font-medium hover:border-line-strong">
            <Inbox size={15} /> {plural(state.proposed_adrs.length, "Review {0} ADR", "Review {0} ADRs")}
          </button>
        )}
        <button onClick={onBoard} className="flex h-10 items-center gap-2 rounded-full bg-primary px-[18px] text-base font-semibold text-primary-foreground">
          <LayoutDashboard size={15} /> {t("Open the board")}
        </button>
      </div>
    </Page>
  );
}

/** The discovery's progress, read again every few seconds while it runs. */
function useProgress(api: DiscoveryApi, running: boolean) {
  const [state, setState] = useState<DiscoveryState | null>(null);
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

interface DiscoveryProps {
  api: DiscoveryApi;
  bots: Bots;
  /** A discovery already started in this repo: skip the brief. */
  started: boolean;
  /** Files the PO chose on the map to give the PM. */
  inputs: string[];
  onStarted: () => void;
  onBoard: () => void;
  onInbox: () => void;
}

/** Idea, then the PM's discovery live, then what it left. */
export function Discovery({ api, bots, started, inputs, onStarted, onBoard, onInbox }: DiscoveryProps) {
  const studio = useApi();
  const [running, setRunning] = useState(started);
  const [busy, setBusy] = useState(false);
  const { state, error, setError } = useProgress(api, running);
  const start = (brief: Brief) => {
    setBusy(true);
    setError(null);
    api.start(brief).then(
      () => (setRunning(true), onStarted()),
      (e: unknown) => setError(String(e)),
    ).finally(() => setBusy(false));
  };
  const resume = () => studio.continueBot("pm", "Continue the discovery where you left off.").catch((e: unknown) => setError(String(e)));
  if (!running) return <IdeaStep inputs={inputs} busy={busy} error={error} onStart={start} />;
  if (!state) return <Page step={2}>{error ? <p role="alert" className="text-xs text-bad">{error}</p> : <Kanban size={16} className="text-ink-3" />}</Page>;
  const pmIdle = !bots.pm || bots.pm.status === "idle";
  if (state.finished && pmIdle) return <DoneStep state={state} onBoard={onBoard} onInbox={onInbox} />;
  return <LiveStep state={state} bots={bots} error={error} onContinue={() => void resume()} onError={setError} />;
}

