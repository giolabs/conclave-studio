import { CircleAlert, CircleCheck, CircleDashed, Download, RefreshCw, SquareTerminal, TerminalSquare } from "lucide-react";
import { useState } from "react";
import { type OnboardingApi, RUNTIME_NAMES, ready } from "../../lib/onboarding";
import type { Runtime, RuntimeCheck, ToolCheck } from "../../lib/types";
import { BackButton, CARD, NextButton, SECONDARY, StatusPill, StepHeader } from "./Frame";
import { t } from "../../lib/i18n";

const SUBS = { claude: t("Anthropic · used by default for all six bots"), codex: t("OpenAI · optional, pick it per bot later") };

interface FixProps {
  api: OnboardingApi;
  onRetry: () => void;
  onError: (e: string) => void;
  /** Opens the install sheet for a runtime that is not on this Mac. */
  onInstall?: (runtime: Runtime) => void;
}

/** The command that fixes a runtime, with the buttons to run it in Terminal and look again. */
function FixRow({ check, api, onRetry, onError, onInstall }: FixProps & { check: RuntimeCheck }) {
  const [opened, setOpened] = useState(false);
  const open = () => api.fix(check.runtime).then(() => setOpened(true), (e: unknown) => onError(String(e)));
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] bg-subtle px-3 py-2.5">
      <span className="text-[12.5px] text-ink-2">{opened ? t("Terminal is open. Finish there, then:") : t("Run in Terminal:")}</span>
      <code className="rounded-md bg-hover px-2 py-1 font-mono text-xs text-ink">{check.fix}</code>
      <span className="flex-1" />
      {!check.installed && onInstall ? (
        <button onClick={() => onInstall(check.runtime)} className={SECONDARY}>
          <Download size={14} />{" "}{t("Install…")}
        </button>
      ) : (
        <button onClick={open} className={SECONDARY}>
          <SquareTerminal size={14} />{" "}{t("Open Terminal")}
        </button>
      )}
      <button onClick={onRetry} className={SECONDARY}>
        <RefreshCw size={14} />{" "}{t("Check again")}
      </button>
    </div>
  );
}

function RuntimeCard({ check, ...fix }: FixProps & { check: RuntimeCheck }) {
  return (
    <li data-testid={`runtime-${check.runtime}`} className={`flex flex-col gap-3.5 p-[18px] ${CARD}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-line bg-subtle text-ink-2">
          <TerminalSquare size={20} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-semibold text-ink">{RUNTIME_NAMES[check.runtime]}</span>
            <span className="truncate font-mono text-[11.5px] text-ink-3">{check.version ?? check.runtime}</span>
          </div>
          <span className="text-[12.5px] text-ink-2">{SUBS[check.runtime]}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <StatusPill tone={check.installed ? "ok" : "bad"}>{check.installed ? t("Installed") : t("Not installed")}</StatusPill>
        {check.installed && <StatusPill tone={check.logged_in ? "ok" : "bad"}>{check.logged_in ? t("Signed in") : t("Not signed in")}</StatusPill>}
        <StatusPill tone="idle" icon={CircleDashed}>
          {check.runtime === "claude" ? t("Default runtime") : t("Optional")}
        </StatusPill>
      </div>
      {!ready(check) && check.fix && <FixRow check={check} {...fix} />}
    </li>
  );
}

function ToolCard({ tool }: { tool: ToolCheck }) {
  const Icon = tool.ok ? CircleCheck : CircleAlert;
  return (
    <li data-testid={`tool-${tool.name}`} className={`flex min-w-0 flex-1 items-center gap-2.5 px-3.5 py-3 ${CARD} rounded-xl`}>
      <Icon size={16} className={`shrink-0 ${tool.ok ? "text-ok" : "text-needs-po"}`} />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="font-mono text-[13px] font-semibold text-ink">{tool.name}</span>
        <span className="truncate text-[11.5px] text-ink-2">{tool.detail}</span>
      </span>
    </li>
  );
}

interface RuntimesProps {
  api: OnboardingApi;
  checks: RuntimeCheck[] | null;
  tools: ToolCheck[] | null;
  error: string | null;
  onRetry: () => void;
  onError: (e: string) => void;
  onInstall?: (runtime: Runtime) => void;
  onBack: () => void;
  onNext: () => void;
}

/** Step 2: the CLIs the bots run on, and git and gh next to them. One ready runtime is enough. */
export function Runtimes({ api, checks, tools, error, onRetry, onError, onInstall, onBack, onNext }: RuntimesProps) {
  const any = checks?.some(ready) ?? false;
  const hint = !checks ? t("Checking claude and codex…") : any ? t("One runtime is enough to continue. You can sign in to the other later.") : t("Sign in to at least one runtime to continue.");
  return (
    <section className="flex w-full max-w-[620px] flex-col gap-6">
      <StepHeader title={t("Connect your runtimes")}>{t("Bots run on the agent CLIs installed on this Mac, with the login they already have. Studio checks them and never reads your credentials.")}</StepHeader>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <ul className="flex flex-col gap-6">{checks?.map((c) => <RuntimeCard key={c.runtime} check={c} api={api} onRetry={onRetry} onError={onError} onInstall={onInstall} />)}</ul>
      <ul aria-label={t("Tools")} className="flex gap-2.5">{tools?.map((tool) => <ToolCard key={tool.name} tool={tool} />)}</ul>
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <p className="min-w-0 flex-1 text-[11.5px] text-ink-3">{hint}</p>
        <NextButton onClick={onNext} disabled={!any}>
          {t("Continue")}
        </NextButton>
      </div>
    </section>
  );
}
