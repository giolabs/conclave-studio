// In-app updates (ADR-0004), as designed in conclave-studio.pen ("Update · …" frames): a toast
// when a release is out, the What's new sheet, the install's progress, and the toast after the
// restart with the read-back of the open repository. "Check updates · …" frames: the check the
// PO starts from the Help menu or the macOS app menu, and its answer.
import { ArrowDownToLine, ArrowRight, Check, CirclePause, Loader, ShieldCheck, Sparkles, Undo2, WifiOff, X, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar } from "../Avatar";
import { ROLES } from "../../lib/format";
import { APP_VERSION } from "../../lib/version";
import { plural, t } from "../../lib/i18n";
import type { Role } from "../../lib/types";
import { CHECK_REQUEST, megabytes, noteLines, snooze, snoozed, type Launch, type ReadBack, type UpdateApi, type UpdateInfo, type UpdateProgress, type UpdateStep } from "../../lib/update";

interface LayerProps {
  api: UpdateApi;
  /** Bots with a turn in progress. */
  running: Role[];
  /** Bots whose turn was cut off by the restart: "Continue" opens the first one. */
  interrupted: Role[];
  onOpenBot: (role: Role) => void;
  onNotes: () => void;
  now: () => number;
}

type State =
  | { kind: "none" }
  | { kind: "toast"; info: UpdateInfo }
  | { kind: "sheet"; info: UpdateInfo }
  | { kind: "waiting"; info: UpdateInfo }
  | { kind: "installing"; info: UpdateInfo; progress: UpdateProgress | null }
  | { kind: "failed"; info: UpdateInfo; message: string }
  | { kind: "checking" }
  | { kind: "current"; version: string }
  | { kind: "unchecked"; message: string }
  | { kind: "off" };

/** Toasts that answer a check the PO asked for; a new check replaces them. */
const ANSWERS: State["kind"][] = ["none", "current", "unchecked", "off"];
/** How long "You have the latest version" stays, like Finished notices. */
const CURRENT_MS = 8000;

export function UpdateLayer({ api, running, interrupted, onOpenBot, onNotes, now }: LayerProps) {
  const [state, setState] = useState<State>({ kind: "none" });
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [checks, setChecks] = useState<ReadBack[] | null>(null);
  const check = useManualCheck(api, setState);
  const dismiss = useCallback(() => setState({ kind: "none" }), []);
  useUpdateEvents(api, setState, now, check);
  useEffect(() => {
    api.status().then(
      (status) => {
        if (!status.launch?.updated_from) return;
        setLaunch(status.launch);
        api.selfCheck().then(setChecks, (e: unknown) => setChecks([{ name: t("Read back"), ok: false, detail: String(e) }]));
      },
      (e: unknown) => setChecks([{ name: t("Data folder"), ok: false, detail: String(e) }]),
    );
  }, [api]);

  const install = (stopBots: boolean, info: UpdateInfo) => {
    setState({ kind: "installing", info, progress: null });
    api.install(stopBots).catch((e: unknown) => setState({ kind: "failed", info, message: String(e) }));
  };
  const whenIdle = (info: UpdateInfo) => {
    if (running.length === 0) return install(false, info);
    setState({ kind: "waiting", info });
    api.whenIdle(true).catch((e: unknown) => setState({ kind: "failed", info, message: String(e) }));
  };
  const cancelWaiting = (info: UpdateInfo) => {
    api.whenIdle(false).then(() => setState({ kind: "sheet", info }), (e: unknown) => setState({ kind: "failed", info, message: String(e) }));
  };
  const later = (info: UpdateInfo) => {
    snooze(info.version, now());
    setState({ kind: "none" });
  };

  return (
    <>
      {state.kind === "toast" && <AvailableToast info={state.info} onOpen={() => setState({ kind: "sheet", info: state.info })} onLater={() => later(state.info)} />}
      {state.kind === "sheet" && (
        <WhatsNew info={state.info} running={running} onLater={() => later(state.info)} onWhenIdle={() => whenIdle(state.info)} onNow={() => install(running.length > 0, state.info)} onQuit={(on) => api.onQuit(on)} />
      )}
      {(state.kind === "waiting" || state.kind === "installing" || state.kind === "failed") && (
        <Installing state={state} running={running} onCancel={() => cancelWaiting(state.info)} onClose={() => setState({ kind: "none" })} />
      )}
      <CheckAnswer state={state} onRetry={check} onClose={dismiss} />
      {launch?.updated_from && (
        <DoneToast launch={launch} checks={checks} interrupted={interrupted} onContinue={() => interrupted[0] && onOpenBot(interrupted[0])} onNotes={onNotes} onClose={() => setLaunch(null)} />
      )}
    </>
  );
}

type SetState = (update: State | ((s: State) => State)) => void;

/** "Check for updates…": ask now, ignoring an earlier "Later", and answer even when nothing is new. */
function useManualCheck(api: UpdateApi, setState: SetState) {
  const busy = useRef(false);
  const check = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setState((s) => (ANSWERS.includes(s.kind) ? { kind: "checking" } : s));
    const answer = async (): Promise<State> => {
      const status = await api.status();
      if (!status.enabled) return { kind: "off" };
      const info = await api.check();
      return info ? info.minimum ? { kind: "none" } : { kind: "toast", info } : { kind: "current", version: status.current };
    };
    answer()
      .then(
        (next) => setState((s) => (s.kind === "checking" ? next : s)),
        (e: unknown) => setState((s) => (s.kind === "checking" ? { kind: "unchecked", message: String(e) } : s)),
      )
      .finally(() => (busy.current = false));
  }, [api, setState]);
  useEffect(() => {
    window.addEventListener(CHECK_REQUEST, check);
    return () => window.removeEventListener(CHECK_REQUEST, check);
  }, [check]);
  return check;
}

function useUpdateEvents(api: UpdateApi, setState: SetState, now: () => number, check: () => void) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let closed = false;
    const offer = (info: UpdateInfo) => {
      if (!info.minimum) setState((s) => (s.kind === "none" && !snoozed(info.version, now()) ? { kind: "toast", info } : s));
    };
    void api.status().then((status) => { if (!closed && status.available) offer(status.available); }, () => {});
    api
      .listen({
        available: offer,
        progress: (progress) => setState((s) => ("info" in s ? { kind: "installing", info: s.info, progress } : s)),
        failed: (message) => setState((s) => ("info" in s ? { kind: "failed", info: s.info, message } : s)),
        check,
      })
      .then((listening) => (closed ? listening() : (stop = listening)), (e: unknown) => console.error(e));
    return () => {
      closed = true;
      stop?.();
    };
  }, [api, setState, now, check]);
}

const TONES = { accent: "bg-primary-soft text-primary-text", ok: "bg-ok-soft text-ok", warn: "bg-needs-po-soft text-needs-po" };

function Toast({ icon, tone, kind, title, children, onClose }: { icon: ReactNode; tone: keyof typeof TONES; kind: string; title: string; children: ReactNode; onClose: () => void }) {
  const soft = TONES[tone];
  return (
    <aside role="status" className="fixed right-6 bottom-6 z-40 flex w-[372px] gap-2.5 rounded-xl border border-line bg-popover p-3 shadow-lg">
      <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full ${soft}`}>{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <span className={`rounded px-1.5 text-[10px] font-semibold ${soft}`}>{kind}</span>
          <span className="flex-1" />
          <span className="text-[10.5px] text-ink-3">{t("now")}</span>
          <button aria-label={t("Close")} onClick={onClose} className="text-ink-3 hover:text-ink">
            <X size={12} />
          </button>
        </div>
        <p className="text-[12.5px] font-semibold text-ink">{title}</p>
        {children}
      </div>
    </aside>
  );
}

/** The answer to a check the PO asked for: checking, up to date, could not check, or off in this build. */
function CheckAnswer({ state, onRetry, onClose }: { state: State; onRetry: () => void; onClose: () => void }) {
  const current = state.kind === "current";
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(onClose, CURRENT_MS);
    return () => clearTimeout(timer);
  }, [current, onClose]);
  const text = (line: string) => <p className="text-[11.5px] leading-[1.35] text-ink-2">{line}</p>;
  switch (state.kind) {
    case "checking":
      return (
        <Toast icon={<Loader size={14} className="animate-spin" />} tone="accent" kind={t("Update")} title={t("Checking for updates…")} onClose={onClose}>
          {text(t("Looking for a version newer than {0}.", APP_VERSION))}
        </Toast>
      );
    case "current":
      return (
        <Toast icon={<Check size={14} />} tone="ok" kind={t("Up to date")} title={t("You have the latest version")} onClose={onClose}>
          {text(t("Conclave Studio {0} is the newest release. Checked just now.", state.version))}
        </Toast>
      );
    case "unchecked":
      return (
        <Toast icon={<WifiOff size={14} />} tone="warn" kind={t("Update")} title={t("Couldn't check for updates")} onClose={onClose}>
          {text(t("GitHub did not answer. Studio checks again at launch and once a day."))}
          <p className="font-mono text-[10.5px] break-words text-ink-3">{state.message}</p>
          <div className="flex items-center gap-2 pt-1">
            <Button size="sm" onClick={onRetry}>{t("Try again")}</Button>
            <Button size="sm" variant="outline" onClick={onClose}>{t("Close")}</Button>
          </div>
        </Toast>
      );
    case "off":
      return (
        <Toast icon={<ArrowDownToLine size={14} />} tone="accent" kind={t("Update")} title={t("Updates are off in this build")} onClose={onClose}>
          {text(t("This build has no update key. Install new versions from the releases page."))}
        </Toast>
      );
    default:
      return null;
  }
}

function AvailableToast({ info, onOpen, onLater }: { info: UpdateInfo; onOpen: () => void; onLater: () => void }) {
  return (
    <Toast icon={<ArrowDownToLine size={14} />} tone="accent" kind={t("Update")} title={t("Conclave Studio {0} is ready", info.version)} onClose={onLater}>
      <p className="text-[11.5px] leading-[1.35] text-ink-2">{t("You have {0}. Your projects, settings and bot sessions stay as they are.", info.current)}</p>
      <div className="flex items-center gap-2 pt-1">
        <Button size="sm" onClick={onOpen}>{t("See what's new")}</Button>
        <Button size="sm" variant="outline" onClick={onLater}>{t("Later")}</Button>
      </div>
    </Toast>
  );
}

function SheetFrame({ title, info, meta, children, footer, onDismiss }: { title: string; info: UpdateInfo; meta: string; children: ReactNode; footer: ReactNode; onDismiss?: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onDismiss?.()}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100%-3rem)] w-full max-w-[560px] flex-col gap-0 overflow-hidden rounded-2xl border border-line bg-popover p-0 shadow-lg ring-0 sm:max-w-[560px]">
        <header className="flex items-center gap-3.5 px-6 pt-[22px] pb-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-primary text-primary-foreground">
            <ArrowDownToLine size={22} />
          </span>
          <div className="flex min-w-0 flex-col gap-[3px]">
            <DialogTitle className="text-[17px] font-bold text-ink">{title}</DialogTitle>
            <DialogDescription className="flex items-center gap-1.5 text-xs text-ink-3">
              <span className="font-mono text-ink-2">{info.current}</span>
              <ArrowRight size={12} />
              <span className="font-mono font-semibold text-primary-text">{info.version}</span>
              <span>· {meta}</span>
            </DialogDescription>
          </div>
        </header>
        <div className="flex flex-col gap-4 overflow-y-auto px-6 pt-1 pb-5">{children}</div>
        <footer className="flex items-center gap-2 border-t border-line bg-subtle px-6 py-3.5">{footer}</footer>
      </DialogContent>
    </Dialog>
  );
}

function BotsBox({ running, children }: { running: Role[]; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-[10px] bg-needs-po-soft p-3.5">
      <p className="flex items-center gap-2 text-[12.5px] font-semibold text-needs-po">
        <CirclePause size={14} />
        {plural(running.length, "{0} bot is working", "{0} bots are working")}
      </p>
      {running.map((role) => (
        <p key={role} className="flex items-center gap-2 text-xs text-ink">
          <Avatar role={role} size={20} />
          {ROLES[role].short}
        </p>
      ))}
      {children}
    </section>
  );
}

function WhatsNew({ info, running, onLater, onWhenIdle, onNow, onQuit }: { info: UpdateInfo; running: Role[]; onLater: () => void; onWhenIdle: () => void; onNow: () => void; onQuit: (on: boolean) => Promise<void> }) {
  const [wait, setWait] = useState(true);
  const [atQuit, setAtQuit] = useState(false);
  const lines = noteLines(info.notes);
  const busy = running.length > 0;
  const toggleQuit = (on: boolean) => {
    setAtQuit(on);
    onQuit(on).catch((e: unknown) => console.error(e));
  };
  return (
    <SheetFrame
      title={t("Update to Conclave Studio {0}", info.version)}
      info={info}
      meta={t("released {0}", info.date ? new Date(info.date * 1000).toLocaleDateString() : t("recently"))}
      onDismiss={onLater}
      footer={
        <>
          <label className="flex items-center gap-2 text-xs text-ink-2">
            <input type="checkbox" checked={atQuit} onChange={(e) => toggleQuit(e.target.checked)} />
            {t("Install when I quit instead")}
          </label>
          <span className="flex-1" />
          <Button variant="outline" onClick={onLater}>{t("Later")}</Button>
          <Button disabled={atQuit} onClick={busy && wait ? onWhenIdle : onNow}>{busy && wait ? t("Update when they finish") : t("Update and restart")}</Button>
        </>
      }
    >
      {lines.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">{t("What's new")}</h3>
          {lines.map((line) => (
            <p key={line} className="flex gap-2.5 text-[12.5px] leading-[1.4] text-ink-2">
              <Sparkles size={14} className="mt-0.5 shrink-0 text-primary-text" />
              {line}
            </p>
          ))}
        </section>
      )}
      <section className="flex flex-col gap-2 rounded-[10px] bg-ok-soft p-3.5">
        <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ok">
          <ShieldCheck size={14} />
          {t("Nothing is lost")}
        </p>
        <p className="text-xs leading-[1.4] text-ink">
          {t("Kept as they are: your projects list, language, theme, tour progress, team settings, every .conclave/ folder and the conclave command on your PATH. Studio backs up its data before it installs, and keeps the last 3 backups.")}
        </p>
      </section>
      {busy && (
        <BotsBox running={running}>
          <p className="text-xs text-ink-2">{t("Choose how to update. Either way their work is kept.")}</p>
          <Choice selected={wait} onSelect={() => setWait(true)} title={t("Update when they finish")} detail={t("Recommended. Studio waits until no bot is running, then restarts. Nothing is cut off.")} />
          <Choice selected={!wait} onSelect={() => setWait(false)} title={t("Stop them and update now")} detail={t("Their turns are saved; press Continue on each bot after the restart.")} />
        </BotsBox>
      )}
    </SheetFrame>
  );
}

function Choice({ selected, onSelect, title, detail }: { selected: boolean; onSelect: () => void; title: string; detail: string }) {
  return (
    <button role="radio" aria-checked={selected} onClick={onSelect} className={`flex gap-2.5 rounded-lg bg-surface p-2.5 text-left ${selected ? "border-[1.5px] border-primary" : "border border-line"}`}>
      <span className={`mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full bg-surface ${selected ? "border-4 border-primary" : "border border-line-strong"}`} />
      <span className="flex flex-col gap-0.5">
        <span className="text-[12.5px] font-semibold text-ink">{title}</span>
        <span className="text-[11.5px] leading-[1.35] text-ink-2">{detail}</span>
      </span>
    </button>
  );
}

const STEPS: [UpdateStep, string][] = [
  ["bots", "Saving the bots' turns"],
  ["backup", "Backing up Studio's data"],
  ["download", "Downloading and checking the signature"],
  ["install", "Installing"],
  ["restart", "Restarting"],
];

type InstallState = Extract<State, { kind: "waiting" | "installing" | "failed" }>;

function Installing({ state, running, onCancel, onClose }: { state: InstallState; running: Role[]; onCancel: () => void; onClose: () => void }) {
  const at = state.kind === "installing" && state.progress ? STEPS.findIndex(([s]) => s === state.progress?.step) : -1;
  const title = state.kind === "waiting" ? t("Waiting for the bots to finish") : state.kind === "failed" ? t("The update did not install") : t("Updating to {0}", state.info.version);
  return (
    <SheetFrame
      title={title}
      info={state.info}
      meta={state.kind === "failed" ? t("you are still on {0}", state.info.current) : t("don't turn off your Mac")}
      footer={
        <>
          <span className="flex-1" />
          {state.kind === "waiting" && <Button variant="outline" onClick={onCancel}>{t("Cancel")}</Button>}
          {state.kind === "failed" && <Button variant="outline" onClick={onClose}>{t("Close")}</Button>}
        </>
      }
    >
      {state.kind === "waiting" && <BotsBox running={running}><p className="text-xs text-ink-2">{t("Studio installs and restarts as soon as the last one finishes its turn.")}</p></BotsBox>}
      {state.kind === "failed" && (
        <p role="alert" className="flex gap-2 rounded-[10px] bg-bad-soft p-3 text-xs text-bad">
          <TriangleAlert size={14} className="shrink-0" />
          {state.message}
        </p>
      )}
      {state.kind === "installing" && (
        <ol className="flex flex-col gap-3">
          {STEPS.map(([step, label], i) => (
            <StepRow key={step} label={t(label)} state={i < at ? "done" : i === at ? "active" : "todo"} progress={step === "download" && i === at ? state.progress : null} />
          ))}
        </ol>
      )}
      <p className="flex gap-2 rounded-[10px] bg-subtle p-3 text-xs leading-[1.4] text-ink-2">
        <Undo2 size={14} className="shrink-0" />
        {t("If anything fails, {0} keeps running with your data untouched. Nothing is replaced until the download is verified.", state.info.current)}
      </p>
    </SheetFrame>
  );
}

function StepRow({ label, state, progress }: { label: string; state: "done" | "active" | "todo"; progress: UpdateProgress | null }) {
  const dot = state === "done" ? "bg-ok text-white" : state === "active" ? "bg-primary text-white" : "border border-line-strong bg-surface";
  const percent = progress?.total ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : null;
  return (
    <li className="flex gap-2.5">
      <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full ${dot}`}>
        {state === "done" && <Check size={11} />}
        {state === "active" && <Loader size={11} className="motion-safe:animate-spin" />}
      </span>
      <div className="flex flex-1 flex-col gap-1.5">
        <span className={`text-[12.5px] ${state === "todo" ? "text-ink-3" : "text-ink"} ${state === "active" ? "font-semibold" : ""}`}>{label}</span>
        {progress && (
          <>
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
              <span className="block h-full rounded-full bg-primary" style={{ width: `${percent ?? 30}%` }} />
            </span>
            <span className="text-[11px] text-ink-3">{progress.total ? t("{0} of {1} MB", megabytes(progress.downloaded), megabytes(progress.total)) : t("{0} MB", megabytes(progress.downloaded))}</span>
          </>
        )}
      </div>
    </li>
  );
}

function DoneToast({ launch, checks, interrupted, onContinue, onNotes, onClose }: { launch: Launch; checks: ReadBack[] | null; interrupted: Role[]; onContinue: () => void; onNotes: () => void; onClose: () => void }) {
  const failed = checks?.filter((c) => !c.ok) ?? [];
  return (
    <Toast icon={failed.length ? <TriangleAlert size={14} /> : <Check size={14} />} tone={failed.length ? "accent" : "ok"} kind={t("Updated")} title={t("You're on Conclave Studio {0}", APP_VERSION)} onClose={onClose}>
      <p className="text-[11.5px] leading-[1.35] text-ink-2">
        {checks === null ? t("Reading this repository back with the new version…") : failed.length ? t("Something in this repository can't be read by the new version. Don't start a bot yet:") : t("Your projects and settings are here. Studio read this repository back with the new version:")}
      </p>
      {checks && checks.length > 0 && (
        <ul className="flex flex-col gap-1 py-0.5">
          {checks.map((c) => (
            <li key={c.name} className="flex items-start gap-1.5 text-[11.5px] text-ink-2">
              {c.ok ? <Check size={12} className="mt-0.5 shrink-0 text-ok" /> : <TriangleAlert size={12} className="mt-0.5 shrink-0 text-bad" />}
              <span>{t(c.name)} · {c.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && launch.backup && <p className="text-[11px] break-all text-ink-3">{t("Your data before the update: {0}", launch.backup)}</p>}
      <div className="flex items-center gap-2 pt-1">
        {interrupted.length > 0 && failed.length === 0 && <Button size="sm" onClick={onContinue}>{plural(interrupted.length, "Continue {0} bot", "Continue {0} bots")}</Button>}
        <Button size="sm" variant="outline" onClick={onNotes}>{t("What's new")}</Button>
      </div>
    </Toast>
  );
}

