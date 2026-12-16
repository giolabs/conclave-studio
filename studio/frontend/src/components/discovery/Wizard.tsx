import { Activity, CirclePause, FileText, Gauge } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Bots } from "../../lib/bots";
import type { DiscoveryBudget, DiscoveryRecovery, DiscoveryTemplate } from "../../lib/discovery";
import { ROLES } from "../../lib/format";
import type { HistoryEntry } from "../../lib/history";
import { lang, t } from "../../lib/i18n";
import type { Role } from "../../lib/types";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Header, Page, Panel, Pill, Primary, Secondary } from "./parts";

const ROLES_IN_DISCOVERY = ["pm", "tech_lead", "backend", "frontend", "designer", "qa"] as const;
const TEMPLATE_ROLES = {
  balanced: { pm: "Sonnet", tech_lead: "Opus", backend: "Opus", frontend: "Sonnet", designer: "Sonnet", qa: "Sonnet" },
  max_quality: { pm: "Opus", tech_lead: "Opus", backend: "Opus", frontend: "Opus", designer: "Opus", qa: "Opus" },
} satisfies Record<DiscoveryTemplate, Record<(typeof ROLES_IN_DISCOVERY)[number], string>>;

function label(template: DiscoveryTemplate) {
  return template === "balanced" ? t("Balanced") : t("Maximum quality");
}

type Session = { path: string; written: number; total: number; runtime?: string };

export function ChooseDiscoveryModels({ session, busy, error, onBack, onStart }: {
  session?: Session; busy: boolean; error: string | null; onBack: () => void;
  onStart: (template: DiscoveryTemplate) => void;
}) {
  const [template, setTemplate] = useState<DiscoveryTemplate>("balanced");
  return (
    <Page step={2} selectingModels session={session}>
      <Header eyebrow={t("Discovery settings")} title={t("Choose how your team works")}>
        {t("This model template applies to this Discovery. Review the models before you start.")}
      </Header>
      <fieldset className="discovery-model-options">
        <legend className="sr-only">{t("Discovery model template")}</legend>
        {(["balanced", "max_quality"] as const).map((option) => {
          const selected = option === template;
          const balanced = option === "balanced";
          return (
            <label key={option} className="discovery-model-card" data-selected={selected}>
              <input type="radio" name="discovery-template" value={option} checked={selected} disabled={busy} onChange={() => setTemplate(option)} />
              <span className="discovery-model-title">{label(option)}</span>
              <span><Pill tone={balanced ? "primary" : "idle"}>{balanced ? t("Lower consumption") : t("Higher consumption")}</Pill></span>
              <span>{balanced
                ? t("Validate the idea and prepare the first plan, with Opus for technical decisions.")
                : t("Use Opus throughout for complex decisions. This can take longer and use more of your plan.")}</span>
              <span className="discovery-model-roles">{balanced
                ? <>{t("PM, Frontend, Design and QA · Sonnet")}<br />{t("Tech Lead and Backend · Opus")}</>
                : t("All roles · Claude Opus, high effort")}</span>
            </label>
          );
        })}
      </fieldset>
      <p className="discovery-wizard-notice">{t("If Claude Code reaches a limit, you can confirm a switch to Codex and see which model it uses.")}</p>
      <BudgetMetrics budget={{ active_ms: 0, limit_ms: 1_800_000, tokens: 0, cached: 0, reported: false, waiting_for_user: false, hold: null }} />
      {error && <p role="alert" className="text-bad">{error}</p>}
      <div className="discovery-wizard-actions">
        <Secondary onClick={onBack} label={t("Back")} />
        <Primary onClick={() => onStart(template)} busy={busy} disabled={busy} label={template === "balanced" ? t("Start with Balanced") : t("Start with Maximum quality")} />
      </div>
    </Page>
  );
}

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return t("{0} min {1} s", Math.floor(seconds / 60), seconds % 60);
}

function tokens(n: number) {
  return new Intl.NumberFormat(lang(), { notation: "compact", maximumFractionDigits: 2 }).format(n);
}

export function BudgetMetrics({ budget, waiting = false }: { budget: DiscoveryBudget; waiting?: boolean }) {
  return (
    <>
      <dl className="discovery-budget-metrics">
        <div><dt>{t("Active time · up to {0} min", Math.round(budget.limit_ms / 60_000))}</dt><dd>{duration(budget.active_ms)}{waiting ? " · " + t("Paused") : ""}</dd></div>
        <div><dt>{t("Budget tokens · up to 3M")}</dt><dd>{budget.reported ? tokens(budget.tokens) : "—"}</dd></div>
        <div><dt>{t("Cached input tokens")}</dt><dd>{budget.reported ? tokens(budget.cached) : "—"}</dd></div>
      </dl>
      {!budget.reported && <p className="discovery-budget-hint">{t("Token usage appears when the agent reports it.")}</p>}
      {!budget.hold && (budget.limit_ms - budget.active_ms <= 600_000 || budget.tokens >= 600_000) && (
        <p role="status" className="discovery-wizard-notice">
          {budget.limit_ms - budget.active_ms <= 600_000 ? t("Less than 10 minutes of active time remain.") : t("Discovery has used at least 600,000 budget tokens.")}
        </p>
      )}
    </>
  );
}

function activityText(entry: HistoryEntry): string | null {
  const e = entry.event;
  if (!e) return null;
  switch (e.type) {
    case "session_started": return t("Started a Discovery run");
    case "action_started":
      switch (e.action.kind) {
        case "search": return t("Researching sources");
        case "read_file": return t("Reading {0}", e.action.path.split("/").pop() ?? e.action.path);
        case "edit_file": return t("Updating a draft");
        default: return t("Using a tool");
      }
    case "question_asked": return t("Asked for your input");
    case "approval_requested": return t("Requested permission");
    case "turn_completed": return e.ok ? t("Finished its turn") : t("The run stopped");
    default: return null;
  }
}

function roleStatus(role: Role, bots: Bots, waitingForUser: boolean) {
  if (role !== "pm") return t("Unassigned");
  const bot = bots[role];
  if (waitingForUser) return t("Waiting for you");
  if (bot?.status === "paused") return t("Paused");
  if (bot?.status === "thinking" || bot?.status === "working" || bot?.status === "waiting_for_po") return t("In progress");
  return t("Idle");
}

export function DiscoveryActivity({ history, bots, recovery, onPause }: {
  history: HistoryEntry[]; bots: Bots; recovery: DiscoveryRecovery; onPause: () => void;
}) {
  const actions = history.filter((entry) => entry.bot === "pm").map((entry) => ({ entry, title: activityText(entry) }))
    .filter(({ title }) => title !== null).slice(-5).reverse();
  const current = bots.pm;
  const paused = current?.status === "paused";
  const waiting = recovery.budget.waiting_for_user || paused;
  const canPause = paused || current?.status === "thinking" || current?.status === "working";
  const lastAction = actions[0]?.entry.at_ms;
  const stale = canPause && !waiting && lastAction !== undefined && Date.now() - lastAction >= 120_000;
  const model = [...history].reverse().find((entry) => entry.bot === "pm" && entry.event?.type === "session_started")?.event;
  return (
    <section className="discovery-live-grid" aria-label={t("Live Discovery activity")}>
      <Panel icon={Activity} title={t("Live activity")} tag={stale ? t("No new activity in 2 minutes") : roleStatus("pm", bots, recovery.budget.waiting_for_user)}>
        <ol className="discovery-live-feed">
          {actions.map(({ entry, title }, i) => <li key={`${entry.at_ms}:${i}`}>
            <span><strong>PM</strong> · {title}</span>
            <time dateTime={new Date(entry.at_ms).toISOString()}>{new Date(entry.at_ms).toLocaleTimeString(lang(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
          </li>)}
          {!actions.length && <li>{t("Agent activity will appear here.")}</li>}
        </ol>
      </Panel>
      <Panel icon={FileText} title={recovery.template ? t("Team · {0}", label(recovery.template)) : t("Discovery team")}>
        <ul className="discovery-live-team">
          {ROLES_IN_DISCOVERY.map((role) => {
            const planned = recovery.template ? TEMPLATE_ROLES[recovery.template][role] : "—";
            const actual = model?.type === "session_started" ? model.model : null;
            return <li key={role}><strong>{ROLES[role].name}</strong>
              <span title={role === "pm" ? actual ?? "" : ""}>
                {role === "pm" ? actual || (recovery.runtime === "codex" ? "Codex" : planned) : planned}
              </span><span>{roleStatus(role, bots, recovery.budget.waiting_for_user)}</span></li>;
          })}
        </ul>
      </Panel>
      <div className="discovery-live-budget"><BudgetMetrics budget={recovery.budget} waiting={waiting} /></div>
      {canPause && <div className="discovery-wizard-actions"><Secondary onClick={onPause} label={paused ? t("Resume") : t("Pause")} /></div>}
    </section>
  );
}

export function DiscoveryBudgetPause({ session, step, budget, preview, busy, error, extend }: {
  session?: Session; step: number; budget: DiscoveryBudget; preview: ReactNode; busy: boolean;
  error: string | null; extend: () => void;
}) {
  const [open, setOpen] = useState(budget.hold === "tokens");
  const [showDraft, setShowDraft] = useState(false);
  const timedOut = budget.hold === "time";
  return (
    <Page step={step} session={session && { ...session, runtime: t("PM · Session paused") }} side={showDraft ? preview : undefined}>
      <Header eyebrow={t("Discovery budget")} title={t("Discovery reached its execution limit")}>
        {t("Studio saved your drafts and decisions. Discovery is paused.")}
      </Header>
      <section className="discovery-recovery-notice">
        <CirclePause size={24} aria-hidden />
        <div><strong>{timedOut ? t("{0} minutes of active work", Math.round(budget.limit_ms / 60_000)) : t("The 3M token limit was reached")}</strong>
          <p>{t("You can review the saved draft while Discovery is paused.")}</p></div>
      </section>
      <BudgetMetrics budget={budget} waiting />
      {error && <p role="alert" className="text-bad">{error}</p>}
      <div className="discovery-wizard-actions">
        <Secondary onClick={() => setShowDraft(!showDraft)} label={showDraft ? t("Hide draft") : t("View draft")} />
        {timedOut
          ? <Primary onClick={extend} busy={busy} disabled={busy} label={t("Authorize 15 more minutes")} />
          : <Primary onClick={() => setOpen(true)} label={t("Review budget")} />}
      </div>
      {!timedOut && <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="discovery-recovery-dialog">
          <div className="discovery-recovery-icon"><Gauge size={21} /></div>
          <DialogTitle>{t("The 3M token limit was reached")}</DialogTitle>
          <DialogDescription>{t("The budget counts new input and output. Cached reads are shown separately.")}</DialogDescription>
          <BudgetMetrics budget={budget} waiting />
          <DialogClose className="discovery-recovery-link">{t("Close")}</DialogClose>
        </DialogContent>
      </Dialog>}
    </Page>
  );
}
