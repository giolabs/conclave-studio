import { Check, Copy, RefreshCw, SquareTerminal, TriangleAlert, Workflow } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import type { Runtime, RuntimeCheck } from "../lib/types";
import { t } from "../lib/i18n";

const NAMES: Record<Runtime, string> = { claude: t("Claude Code"), codex: t("Codex") };

function state(c: RuntimeCheck): string {
  if (!c.installed) return t("Not installed");
  return c.logged_in ? t("Ready") : t("Not signed in");
}

/** One CLI: its version, whether it is ready, and the command that fixes it. */
function RuntimeRow({ check, onError }: { check: RuntimeCheck; onError: (e: string) => void }) {
  const api = useApi();
  const [copied, setCopied] = useState(false);
  const [opened, setOpened] = useState(false);
  const fix = () => api.setupFix(check.runtime).then(() => setOpened(true), (e: unknown) => onError(String(e)));
  const ready = check.installed && check.logged_in;
  const copy = () => {
    if (!check.fix) return;
    navigator.clipboard.writeText(check.fix).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <li data-testid={`runtime-${check.runtime}`} className="flex gap-2.5">
      <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${ready ? "bg-ok-soft text-ok" : "bg-needs-po-soft text-needs-po"}`}>{ready ? <Check size={11} /> : <TriangleAlert size={10} />}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <div className="flex items-baseline gap-2">
          <span className="text-[12.5px] font-semibold text-ink">{NAMES[check.runtime]}</span>
          <span className="truncate font-mono text-[10.5px] text-ink-2">{check.version ?? check.runtime}</span>
          <span className="flex-1" />
          <span className={`text-[11.5px] font-medium ${ready ? "text-ok" : "text-needs-po"}`}>{state(check)}</span>
        </div>
        {!ready && (
          <>
            <p className="text-xs text-ink-2">{opened ? t("Terminal is open. Finish there; Studio checks again when you come back.") : check.installed ? t("{0} signs you in from Terminal, with its own login:", NAMES[check.runtime]) : t("Install it from Terminal, then check again:")}</p>
            <div className="flex gap-2">
              <button onClick={copy} title={t("Copy")} className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[9px] border border-line bg-surface px-2.5 text-left font-mono text-[11.5px] text-ink hover:border-line-strong">
                <span className="flex-1 truncate">{check.fix}</span>
                {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} className="text-ink-3" />}
              </button>
              <button onClick={fix} className="flex h-7 shrink-0 items-center gap-1.5 rounded-[9px] bg-accent px-[11px] text-[12.5px] font-semibold text-on-accent">
                <SquareTerminal size={13} /> {check.installed ? t("Sign in to {0}", NAMES[check.runtime]) : t("Install {0}", NAMES[check.runtime])}
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Replaces the design's Sign in (ADR-0003, question 3): Studio has no account of its own.
 * Bots use the login already in the user's `claude` and `codex` CLIs.
 */
export function SetupScreen({ onContinue, version }: { onContinue: () => void; version?: string }) {
  const api = useApi();
  const [checks, setChecks] = useState<RuntimeCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // The rows stay while a new check runs, so a row keeps what it already told the user.
  const load = useCallback(() => {
    setChecking(true);
    setError(null);
    api
      .setupCheck()
      .then(setChecks, (e: unknown) => setError(String(e)))
      .finally(() => setChecking(false));
  }, [api]);
  useEffect(load, [load]);
  // Coming back from Terminal after a sign-in is the moment to look again.
  useEffect(() => {
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);
  const anyReady = checks?.some((c) => c.installed && c.logged_in) ?? false;
  return (
    <main className="flex h-full flex-col" data-tauri-drag-region>
      <div className="h-[52px] shrink-0" data-tauri-drag-region />
      <div className="flex min-h-0 flex-1 items-center justify-center" data-tauri-drag-region>
        <div className="flex w-[420px] flex-col gap-7">
          <header className="flex flex-col items-center gap-2.5 text-center">
            <span className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-on-accent">
              <Workflow size={22} />
            </span>
            <h1 className="text-[22px] leading-[29px] font-semibold">{t("Sign in to your runtimes")}</h1>
            <p className="text-[13px] leading-5 text-ink-2">{t("You are the Product Owner. Bots run on the Claude Code and Codex CLIs already signed in on this Mac, and can never accept on your behalf.")}</p>
          </header>
          <section className="flex flex-col gap-2.5">
            <h2 className="text-[11px] font-semibold text-ink-3">{t("Runtimes on this Mac")}</h2>
            {error && <p role="alert" className="text-xs text-bad">{error}</p>}
            {!checks && !error && <p className="text-xs text-ink-3">{t("Checking claude and codex…")}</p>}
            <ul className="flex flex-col gap-3.5">{checks?.map((c) => <RuntimeRow key={c.runtime} check={c} onError={setError} />)}</ul>
          </section>
          <div className="flex flex-col gap-3">
            <button onClick={onContinue} className={`flex h-10 items-center justify-center rounded-[10px] text-[13.5px] ${anyReady ? "bg-accent font-semibold text-on-accent" : "border border-line-strong bg-surface font-medium text-ink"}`}>
              {anyReady ? t("Continue") : t("Continue without bots")}
            </button>
            <button onClick={load} disabled={checking} className="flex h-10 items-center justify-center gap-2.5 rounded-[10px] border border-line-strong bg-surface text-[13.5px] font-medium text-ink disabled:opacity-60">
              <RefreshCw size={14} />{" "}{t("Check again")}
            </button>
            <p className="pt-0.5 text-center text-[11.5px] text-ink-3">{t("Studio never sees your password or tokens. It only starts the CLIs.")}</p>
          </div>
        </div>
      </div>
      <footer className="flex h-11 shrink-0 items-center gap-4 px-6 text-[11.5px] text-ink-3">
        {version && <span className="font-mono text-[10.5px]">{`conclave-sdd ${version}`}</span>}
        <span>{t("Open source, runs on your git repo")}</span>
      </footer>
    </main>
  );
}
