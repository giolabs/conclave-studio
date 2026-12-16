import { CirclePause, Clock3, FilePen, Info, Layers, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Brief, DiscoveryRecovery, DiscoveryState, Profile, RuntimeAvailability } from "../../lib/discovery";
import type { Runtime } from "../../lib/types";
import { t } from "../../lib/i18n";
import { openLink } from "../../lib/backend";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Header, Page, Panel } from "./parts";

export const agentName = (runtime: Runtime) => runtime === "claude" ? "Claude Code" : "Codex";

function limitName(window: string) {
  if (window === "five_hour") return t("5-hour limit");
  if (window === "seven_day") return t("Weekly limit");
  if (window.endsWith("_minutes")) return t("{0}-minute limit", window.slice(0, -8));
  return t("Usage limit");
}

function formatReset(ms: number) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return t("Reset time unavailable");
  return date.toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}

function AgentRows({ agents }: { agents: DiscoveryRecovery["agents"] }) {
  const labels = {
    available: t("Available"), blocked: t("Paused"), unknown: t("Unverified"),
    missing: t("Not installed"), signed_out: t("Not signed in"),
  };
  return (
    <ul className="discovery-agent-rows">
      {agents.map((agent) => (
        <li key={agent.runtime} data-runtime={agent.runtime}>
          <div className="discovery-agent-heading">
            <span className="discovery-agent-dot" data-status={agent.status} />
            <strong>{agentName(agent.runtime)}</strong>
            <span data-status={agent.status}>{labels[agent.status]}</span>
          </div>
          <div className="discovery-agent-detail">
            {agent.reason === "monthly_spend" && <p>{t("Monthly spend limit · reset time unavailable")}</p>}
            {agent.limits.map((limit) => (
              <p key={limit.window}>
                {limit.resets_at_ms === null
                  ? t("{0} · reset time unavailable", limitName(limit.window))
                  : t("{0} · resets {1}", limitName(limit.window), formatReset(limit.resets_at_ms))}
              </p>
            ))}
            {agent.status === "unknown" && agent.limits.length === 0 && <p>{t("Studio has yet to confirm this agent’s usage allowance.")}</p>}
            {agent.status === "blocked" && agent.reason !== "monthly_spend" && agent.limits.length === 0 && <p>{t("Usage limit · reset time unavailable")}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function pauseTitle(recovery: DiscoveryRecovery, both: boolean) {
  if (recovery.paused === "context") return t("The session reached its context limit");
  if (both) return t("Both agents are paused");
  return recovery.paused === "monthly_spend"
    ? t("{0} reached its monthly spend limit", agentName(recovery.runtime))
    : t("{0} reached a usage limit", agentName(recovery.runtime));
}

function switchLabel(target: RuntimeAvailability, current: Runtime, context: boolean) {
  if (target.runtime === current && context) return t("New session with {0}", agentName(target.runtime));
  return t("Continue with {0}", agentName(target.runtime));
}

interface RecoveryProps {
  recovery: DiscoveryRecovery;
  state: DiscoveryState;
  step: number;
  session?: { path: string; written: number; total: number };
  tracks?: ReactNode;
  preview: ReactNode;
  check(runtime?: Runtime): Promise<void>;
  resume(runtime: Runtime, brief?: Brief): Promise<void>;
  inputs: string[];
}

export function Recovery({ recovery, state, step, session, tracks, preview, check, resume, inputs }: RecoveryProps) {
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [target, setTarget] = useState<Runtime>();
  const [idea, setIdea] = useState("");
  const [kind, setKind] = useState("");
  const [lang, setLang] = useState<Brief["lang"]>("en");
  const [profile, setProfile] = useState<Profile>("somewhat");
  const context = recovery.paused === "context";
  const current = recovery.agents.find((agent) => agent.runtime === recovery.runtime)!;
  const other = recovery.agents.find((agent) => agent.runtime !== recovery.runtime)!;
  const both = recovery.agents.every((agent) => agent.status === "blocked");
  const available = (agent: RuntimeAvailability) => agent.status === "available";
  const contextReady = context && (available(current) || current.status === "unknown");
  const primary = contextReady ? current : available(other) ? other : available(current) ? current : undefined;
  const secondary = primary?.runtime === current.runtime ? other : current;
  const title = pauseTitle(recovery, both);
  const Icon = context ? Layers : both ? CirclePause : Clock3;
  const act = (task: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    void task().catch((error: unknown) => setError(t(String(error)))).finally(() => setBusy(false));
  };
  const continueWith = (runtime: Runtime) => {
    if (!recovery.has_brief) {
      setTarget(runtime);
      return;
    }
    act(() => resume(runtime));
  };
  const note = context
    ? t("A new session uses the brief, saved decisions, and documents as its starting point.")
    : both ? t("Your saved documents are still available in the repository.")
      : recovery.paused === "monthly_spend"
        ? t("A weekly reset may leave the monthly spend limit in place.")
        : t("Studio starts a new session and picks up from the work saved in the repository.");
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <Page step={step} session={session && { ...session, runtime: t("PM · Session paused") }} side={
        <div className="discovery-recovery-side">
          {state.preview ? preview : (
            <Panel icon={FilePen} title={t("First document")} tag={t("Paused")}>
              <p className="discovery-empty-preview">{t("The first document will appear here when the PM resumes research.")}</p>
            </Panel>
          )}
          <Panel icon={CirclePause} title={t("Agent availability")}><AgentRows agents={recovery.agents} /></Panel>
        </div>
      }>
        <Header eyebrow={t("Discovery · PM")} title={t("Research paused")}>
          {context ? t("The PM’s session ran out of context. A new session can pick up from saved progress.")
            : both ? t("Discovery can resume when one of the agents is available again.")
              : t("The PM stopped because of a usage limit. Check which agent can continue the project.")}
        </Header>
        <section className="discovery-recovery-notice">
          <CirclePause size={24} aria-hidden />
          <div>
            <strong>{title}</strong>
            <p>{t("Your saved documents are still available in the repository.")}</p>
            <DialogTrigger className="discovery-recovery-link">{t("View agent availability")}</DialogTrigger>
          </div>
        </section>
        {tracks}
      </Page>
      <DialogContent className="discovery-recovery-dialog" showCloseButton={false}>
        <DialogClose disabled={busy} aria-label={t("Close")} className="discovery-dialog-close"><X size={17} /></DialogClose>
        <div className="discovery-recovery-icon"><Icon size={21} aria-hidden /></div>
        <DialogTitle className="discovery-recovery-title">{target ? t("Recover your original idea") : title}</DialogTitle>
        <DialogDescription>
          {target
            ? t("This Discovery began before Studio saved briefs. Enter the original idea to resume from your existing files.")
            : primary ? t("{0} can pick up Discovery from the work already saved.", agentName(primary.runtime))
              : both ? t("Both agents reached a limit. You can check again when their usage renews.")
                : t("Check the other agent’s availability to continue Discovery.")}
        </DialogDescription>
        {target ? (
          <div className="discovery-restore-brief">
            <label>{t("The idea")}<textarea rows={4} value={idea} onChange={(e) => setIdea(e.target.value)} /></label>
            <label>{t("Kind of product")}<input value={kind} onChange={(e) => setKind(e.target.value)} /></label>
            <label>{t("Documents in")}<select value={lang} onChange={(e) => setLang(e.target.value as Brief["lang"])}><option value="en">English</option><option value="es">Español</option></select></label>
            <label>
              {t("How technical should the questions be?")}
              <select value={profile} onChange={(e) => setProfile(e.target.value as Profile)}>
                <option value="technical">{t("Technical")}</option>
                <option value="somewhat">{t("Somewhat")}</option>
                <option value="not technical">{t("Not technical")}</option>
              </select>
            </label>
          </div>
        ) : (
          <>
            <AgentRows agents={recovery.agents} />
            <p className="discovery-recovery-note"><Info size={16} aria-hidden /> {note}</p>
            {recovery.agents.some((agent) => agent.runtime === "claude" && agent.reason === "monthly_spend") && (
              <button className="discovery-recovery-link" disabled={busy} onClick={() => act(() => openLink("https://claude.ai/settings/usage"))}>
                {t("View usage in Claude")}
              </button>
            )}
          </>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <div className="discovery-recovery-actions">
          {target ? <button disabled={busy} onClick={() => setTarget(undefined)}>{t("Back")}</button> : <DialogClose disabled={busy}>{t("Close")}</DialogClose>}
          {target ? (
            <button data-primary disabled={busy || !idea.trim()} onClick={() => act(() => resume(target, { idea, kind, lang, profile, inputs }))}>
              {t("Continue with {0}", agentName(target))}
            </button>
          ) : primary ? (
            <>
              {available(secondary) && <button disabled={busy} onClick={() => continueWith(secondary.runtime)}>{switchLabel(secondary, recovery.runtime, context)}</button>}
              <button data-primary disabled={busy} onClick={() => continueWith(primary.runtime)}>{switchLabel(primary, recovery.runtime, context)}</button>
            </>
          ) : (
            <button data-primary disabled={busy} onClick={() => act(() => check(both || other.status !== "unknown" ? undefined : other.runtime))}>
              {busy ? t("Checking…") : !both && other.status === "unknown" ? t("Check {0}", agentName(other.runtime)) : t("Check again")}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
