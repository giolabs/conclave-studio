import { ArrowLeftRight, Check, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { Checked, ConvertState, Found, Run, Scan } from "../../lib/convert";
import { plural, t } from "../../lib/i18n";

const SOURCE_NAMES: Record<Found["format"], string> = {
  scrum: "Scrum Conclave plugin",
  openspec: "OpenSpec",
  spec_kit: "Spec Kit",
  gsd: "GSD planning",
  adr_folder: "ADRs in another format",
  mvp_idea: "Product docs (mvp-idea)",
  agent_rules: "Agent rules",
};

const PLAN_LABELS: Record<Found["plan"], string> = { convert: "Convert", context: "Keep as context", keep: "Keep" };

const card = "rounded-2xl border border-line-strong bg-popover shadow-lg";
const primary = "flex h-[30px] items-center gap-1.5 rounded-[9px] bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const secondary = "flex h-[30px] items-center rounded-[9px] border border-line bg-surface px-3 text-sm";

function Icon() {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-primary text-primary-foreground">
      <ArrowLeftRight size={20} />
    </span>
  );
}

/** Bottom-right while the project's documents are read. The PO keeps working. */
export function ScanToast() {
  return (
    <div role="status" data-testid="convert-scan" className={`absolute right-6 bottom-5 z-20 flex w-[372px] items-center gap-2.5 p-3.5 ${card}`}>
      <LoaderCircle size={20} className="shrink-0 animate-spin text-primary" />
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{t("Looking for documents Conclave can use")}</span>
        <span className="text-xs text-ink-2">{t("Reading the project in the background. Keep working.")}</span>
      </div>
    </div>
  );
}

// The scan's count labels, as "{0} one" / "{0} many".
const COUNT_LABELS: Record<string, [string, string]> = {
  ADRs: ["{0} ADR", "{0} ADRs"],
  stories: ["{0} story", "{0} stories"],
  sprints: ["{0} sprint", "{0} sprints"],
  "product docs": ["{0} product doc", "{0} product docs"],
  files: ["{0} file", "{0} files"],
  "specs and changes": ["{0} spec or change", "{0} specs and changes"],
  "planning files": ["{0} planning file", "{0} planning files"],
};

function counts(f: Found): string {
  return f.counts.map((c) => (COUNT_LABELS[c.label] ? plural(c.n, ...COUNT_LABELS[c.label]) : `${c.n} ${c.label}`)).join(" · ");
}

function SourceRow({ found }: { found: Found }) {
  const on = found.plan === "convert";
  return (
    <li className={`flex items-center gap-3 px-3.5 py-3 ${on ? "bg-surface" : ""}`}>
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${on ? "bg-primary text-primary-foreground" : "border-[1.5px] border-line-strong"}`}>{on && <Check size={11} />}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className="text-sm font-semibold">{t(SOURCE_NAMES[found.format])}</span>
          <span className="truncate font-mono text-2xs text-ink-3">{found.path}</span>
        </span>
        <span className="text-xs text-ink-2">{counts(found)}</span>
      </span>
      <span className={`shrink-0 rounded-md px-2 py-0.5 text-2xs font-semibold ${on ? "bg-primary/15 text-primary" : "bg-subtle text-ink-2"}`}>{t(PLAN_LABELS[found.plan])}</span>
    </li>
  );
}

/** What the scan found and what converting does. The PO converts, waits, or turns it off. */
export function ConvertDialog({ repo, scan, onConvert, onLater, onNever }: { repo: string; scan: Scan; onConvert: () => void; onLater: () => void; onNever: () => void }) {
  const [never, setNever] = useState(false);
  const steps = [
    t("Closes {0} and switches to a new branch, conclave-import-scrum.", repo),
    t("Writes {0}, keeping the numbers: ADR-001 → ADR-0001, FS-005 → SPEC-0005.", plural(scan.pending, "{0} conclave document", "{0} conclave documents")),
    t("Turns missing parts into grey zones for you, {0} in this project. Accepted ADRs come back as proposed.", scan.grey_zones),
    t("Checks every document, then opens {0} again. The plugin's files stay untouched; nothing is committed.", repo),
  ];
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30">
      <section role="dialog" aria-label={t("Convert to Conclave format")} className={`flex w-[640px] flex-col overflow-hidden ${card}`}>
        <header className="flex items-center gap-3.5 px-6 pt-[22px] pb-3.5">
          <Icon />
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-bold">{t("{0} isn't in Conclave format yet", repo)}</h2>
            <p className="text-xs leading-relaxed text-ink-2">{t("Studio found decisions and plans written with other tools. Convert them so the team, the board and the inbox can work on them.")}</p>
          </div>
        </header>
        <div className="flex flex-col gap-3.5 px-6 pt-1 pb-[18px]">
          <h3 className="text-2xs font-semibold tracking-wide text-ink-3 uppercase">{t("What Studio found")}</h3>
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[10px] border border-line">
            {scan.found.map((f) => (
              <SourceRow key={f.format + f.path} found={f} />
            ))}
          </ul>
          <h3 className="text-2xs font-semibold tracking-wide text-ink-3 uppercase">{t("What converting does")}</h3>
          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={s} className="flex gap-2.5 text-xs leading-relaxed">
                <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-subtle text-2xs font-semibold text-ink-2">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <footer className="flex items-center gap-2 border-t border-line bg-subtle px-6 py-3.5">
          <label className="flex flex-1 items-center gap-2 text-xs text-ink-2">
            <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
            {t("Don't ask again for {0}", repo)}
          </label>
          <button onClick={never ? onNever : onLater} className={secondary}>
            {t("Not now")}
          </button>
          <button onClick={onConvert} className={primary}>
            {t("Convert and reopen")}
          </button>
        </footer>
      </section>
    </div>
  );
}

type StepState = "done" | "run" | "todo" | "failed";

function Step({ state, title, detail }: { state: StepState; title: string; detail?: string }) {
  const dot = { done: "bg-ok text-white", run: "border-2 border-primary bg-primary/15", todo: "border-[1.5px] border-line-strong", failed: "bg-bad text-white" }[state];
  return (
    <li className="flex items-center gap-2.5" data-state={state}>
      <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full ${dot}`}>{state === "done" && <Check size={11} />}</span>
      <span className={`text-sm ${state === "run" ? "font-semibold" : "font-medium"} ${state === "todo" ? "text-ink-3" : ""}`}>{title}</span>
      {detail && <span className="text-xs text-ink-3">{detail}</span>}
    </li>
  );
}

function FileLog({ run }: { run: Run }) {
  return (
    <ul aria-label={t("Converted files")} className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-[10px] bg-subtle p-3 font-mono text-2xs">
      {run.files.map((f) => (
        <li key={f.to} className="flex items-center gap-2">
          <Check size={12} className="shrink-0 text-ok" />
          <span className="min-w-0 truncate text-ink-2">{f.from.split("/").pop()}</span>
          <span className="shrink-0 font-semibold">→ {f.id}</span>
          <span className="flex-1" />
          <span className="shrink-0 font-sans text-ink-3">{plural(f.grey_zones, "{0} grey zone", "{0} grey zones")}</span>
        </li>
      ))}
    </ul>
  );
}

function steps(run: Run, repo: string): [StepState, string, string?][] {
  const failed = run.error !== null;
  const at = (done: boolean, started: boolean): StepState => (done ? "done" : failed && started ? "failed" : started ? "run" : "todo");
  const branchDone = run.branch !== undefined;
  const filesDone = run.checked !== null;
  return [
    ["done", t("Closed {0}", repo)],
    [at(branchDone, true), run.branch ? t("Created branch {0}", run.branch) : t("Creating the branch"), run.branch ? t("nothing committed") : undefined],
    [at(filesDone, branchDone), t("Converting files"), run.total ? t("{0} of {1}", run.files.length, run.total) : undefined],
    [at(filesDone, filesDone), t("Checking the documents"), run.checked ? plural(run.checked.errors, "{0} error", "{0} errors") : undefined],
    [run.reopening ? "run" : "todo", t("Opening {0} again", repo)],
  ];
}

/** The project is closed while its files change: the whole window shows the conversion. */
export function ConvertScreen({ run, repo, onRetry, onGiveUp }: { run: Run; repo: string; onRetry: () => void; onGiveUp: () => void }) {
  const share = run.total ? Math.round((run.files.length / run.total) * 100) : 0;
  return (
    <main data-testid="convert-screen" className="flex h-full w-full items-center justify-center bg-window">
      <section className={`flex w-[600px] flex-col gap-[18px] p-7 ${card}`}>
        <header className="flex items-center gap-3.5">
          <Icon />
          <div className="flex flex-col gap-1">
            <h1 className="text-base font-bold">{t("Converting {0} to Conclave", repo)}</h1>
            <p className="text-xs text-ink-2">{t("{0} is closed while its files change. It opens again when this ends.", repo)}</p>
          </div>
        </header>
        <ol className="flex flex-col gap-2.5">
          {steps(run, repo).map(([state, title, detail]) => (
            <Step key={title} state={state} title={title} detail={detail} />
          ))}
        </ol>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
          <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${share}%` }} />
        </div>
        {run.files.length > 0 && <FileLog run={run} />}
        {run.error && (
          <div role="alert" className="flex flex-col gap-2.5 rounded-[10px] border border-bad p-3 text-xs">
            <span className="text-bad">{run.error}</span>
            <span className="text-ink-2">{t("Files already written stay on the branch: inspect or discard them with git.")}</span>
            <div className="flex gap-2">
              <button onClick={onRetry} className={primary}>
                {t("Retry")}
              </button>
              <button onClick={onGiveUp} className={secondary}>
                {t("Open {0} without converting", repo)}
              </button>
            </div>
          </div>
        )}
        <p className="border-t border-line pt-3 text-2xs leading-relaxed text-ink-3">{t("The plugin's files under conclave/ are read, never changed. Log: ~/Library/Logs/Conclave Studio/studio.log")}</p>
      </section>
    </main>
  );
}

/** Bottom-right once the project is open again. */
export function ConvertedToast({ repo, checked, branch, onAnswer, onChanges, onClose }: { repo: string; checked: Checked; branch: string | null; onAnswer: () => void; onChanges: () => void; onClose: () => void }) {
  const docs = plural(checked.documents, "{0} document", "{0} documents");
  return (
    <div role="status" data-testid="convert-done" className={`absolute right-6 bottom-5 z-20 flex w-[372px] gap-2.5 p-3.5 ${card}`}>
      <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-ok text-white">
        <Check size={14} />
      </span>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">{t("{0} is in Conclave format", repo)}</span>
        <span className="text-xs leading-relaxed text-ink-2">
          {branch ? t("{0} written on branch {1}.", docs, branch) : t("{0} written.", docs)} {t("{0} waiting for you. Nothing is committed.", plural(checked.grey_zones, "{0} grey zone", "{0} grey zones"))}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onAnswer} className="flex h-[26px] items-center rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground">
            {t("Answer grey zones")}
          </button>
          <button onClick={onChanges} className="flex h-[26px] items-center rounded-lg border border-line bg-surface px-2.5 text-xs">
            {t("See what changed")}
          </button>
          <button onClick={onClose} aria-label={t("Close")} className="ml-auto text-xs text-ink-3">
            ×
          </button>
        </div>
      </div>
    </div>
  );
}

/** The scan toast, the dialog and the done toast over an open project. The running screen
 *  replaces the whole window instead, so it is not here. */
export function ConvertLayer({ state, repo, onConvert, onLater, onNever, onAnswer, onChanges, onClose }: { state: ConvertState; repo: string; onConvert: (scan: Scan) => void; onLater: () => void; onNever: () => void; onAnswer: () => void; onChanges: () => void; onClose: () => void }) {
  if (state.phase === "scanning") return <ScanToast />;
  if (state.phase === "offer") return <ConvertDialog repo={repo} scan={state.scan} onConvert={() => onConvert(state.scan)} onLater={onLater} onNever={onNever} />;
  if (state.phase === "done") return <ConvertedToast repo={repo} checked={state.checked} branch={state.branch} onAnswer={onAnswer} onChanges={onChanges} onClose={onClose} />;
  return null;
}
