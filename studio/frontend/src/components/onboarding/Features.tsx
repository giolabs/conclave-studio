import { Activity, Code, FileText, Gauge, GitBranch, GitPullRequest, Inbox, LifeBuoy, Lightbulb, Lock, type LucideIcon, MessageSquare, Scale, ShieldCheck, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { ROLES } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { BackButton, CARD, NextButton, StepHeader } from "./Frame";

/** How many "How it works" pages step 3 has. */
export const FEATURE_PAGES = 3;

const BOTS: [Role, string][] = [
  ["pm", t("Turns ideas into specs and keeps the pipeline moving.")],
  ["tech_lead", t("Writes ADRs and specs, reviews PRs against accepted rules.")],
  ["backend", t("Builds tasks in its own worktree and opens PRs.")],
  ["frontend", t("Builds UI tasks in its own worktree and opens PRs.")],
  ["designer", t("Drafts screens and design tokens for UI tasks.")],
  ["qa", t("Checks every scenario before a task reaches done.")],
];

function Eyebrow({ page }: { page: number }) {
  return (
    <span className="flex items-center gap-1.5 text-2xs font-semibold tracking-wider text-primary-text uppercase">
      <Sparkles size={13} /> {t("How Studio works · {0} of {1}", page + 1, FEATURE_PAGES)}
    </span>
  );
}

function Dots({ page }: { page: number }) {
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: FEATURE_PAGES }, (_, i) => (
        <span key={i} className={`h-[5px] rounded-full ${i === page ? "w-3.5 bg-primary" : i < page ? "w-[5px] bg-primary" : "w-[5px] bg-line-strong"}`} />
      ))}
    </span>
  );
}

function Team() {
  return (
    <>
      <div className={`flex items-center gap-3.5 border-primary bg-primary-soft px-[18px] py-4 ${CARD}`}>
        <Avatar role="po" size={40} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-semibold text-ink">{t("You · Product Owner")}</span>
          <span className="text-sm leading-[19px] text-ink-2">{t("Decides grey zones, accepts ADRs, marks specs ready and approves \"Asks you\" actions.")}</span>
        </div>
        <span className="flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-surface px-2.5 text-xs font-medium text-primary-text">
          <Lock size={12} /> {t("Only you can accept")}
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {BOTS.map(([role, body]) => (
          <li key={role} data-testid={`bot-${role}`} className={`flex flex-col gap-3 p-4 ${CARD}`}>
            <span className="flex items-center gap-2.5">
              <Avatar role={role} size={32} />
              <span className="truncate text-base font-semibold text-ink">{ROLES[role].name}</span>
            </span>
            <p className="text-sm leading-[19px] text-ink-2">{body}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

const STAGES: [LucideIcon, string, string, string, string, string | null][] = [
  [Lightbulb, t("Idea"), t("You"), "var(--role-po)", t("One sentence in the composer."), null],
  [Scale, "ADR", t("Tech Lead bot"), "var(--role-tl)", t("Options, trade-offs and a recommendation."), t("You accept")],
  [FileText, t("Spec"), t("PM bot"), "var(--role-pm)", t("Acceptance criteria with no grey zones."), t("You accept")],
  [Code, t("Code"), t("Backend & Frontend"), "var(--role-be)", t("Each bot in its own worktree and branch."), null],
  [GitPullRequest, t("Review"), t("QA bot"), "var(--role-qa)", t("Tests every scenario and opens the PR."), t("You merge")],
];

function Gate({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-6 w-fit items-center gap-1.5 rounded-full bg-primary-soft px-2.5 text-xs font-semibold text-primary-text">
      <Lock size={11} /> {children}
    </span>
  );
}

function Pipeline() {
  return (
    <ol aria-label={t("From idea to code")} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
      {STAGES.map(([Icon, name, who, color, body, gate]) => (
        <li key={name} className="flex flex-col gap-2">
          <div className={`flex flex-1 flex-col gap-2.5 p-3.5 ${CARD}`}>
            <span className="flex items-center gap-2">
              <span className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-white" style={{ background: color }}>
                <Icon size={15} />
              </span>
              <span className="text-base font-semibold text-ink">{name}</span>
            </span>
            <span className="font-mono text-2xs text-ink-3">{who}</span>
            <span className="text-sm leading-[18px] text-ink-2">{body}</span>
          </div>
          {gate ? <Gate>{gate}</Gate> : <span className="h-6" />}
        </li>
      ))}
    </ol>
  );
}

function GreyZones() {
  return (
    <div className={`flex flex-wrap items-center gap-4 p-[18px] ${CARD}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-needs-po-soft text-needs-po">
        <MessageSquare size={18} />
      </span>
      <span className="flex min-w-[240px] flex-1 flex-col gap-1">
        <span className="text-base font-semibold text-ink">{t("Grey zones become questions, not guesses")}</span>
        <span className="text-sm leading-[19px] text-ink-2">{t("When a spec leaves something open, the bot stops and asks you in the Decision inbox. Your answer is saved in the spec.")}</span>
      </span>
      <span aria-hidden className="flex w-[280px] flex-col gap-2 rounded-lg border border-line bg-subtle p-3">
        <span className="text-xs font-medium text-ink">{t("Do refunds over $500 need a second approval?")}</span>
        <span className="flex gap-1.5">
          <span className="rounded-full bg-primary px-2.5 py-1 text-2xs font-medium text-primary-foreground">{t("Yes, a manager")}</span>
          <span className="rounded-full border border-line-strong bg-surface px-2.5 py-1 text-2xs font-medium text-ink">{t("No")}</span>
        </span>
      </span>
    </div>
  );
}

function Card({ icon: Icon, title, sub, children }: { icon: LucideIcon; title: string; sub: string; children: ReactNode }) {
  return (
    <div className={`flex flex-1 flex-col gap-3 p-4 ${CARD}`}>
      <span className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
          <Icon size={16} />
        </span>
        <span className="flex flex-col">
          <span className="text-base font-semibold text-ink">{title}</span>
          <span className="text-xs text-ink-3">{sub}</span>
        </span>
      </span>
      {children}
    </div>
  );
}

const ASKS: [Role, string, string, string][] = [
  ["tech_lead", "ADR-0004 · Postgres outbox", t("Tech Lead bot · proposed"), t("Accept")],
  ["pm", "SPEC-0012 · Refund approvals", t("PM bot · ready for code?"), t("Mark ready")],
  ["backend", "cargo add sqlx", t("Backend bot · asks to run a command"), t("Allow")],
];

function InboxCard() {
  return (
    <Card icon={Inbox} title={t("Decision inbox")} sub={t("Everything that needs you, in one place")}>
      {ASKS.map(([role, title, sub, action]) => (
        <span key={title} aria-hidden className="flex items-center gap-2.5 rounded-lg bg-subtle p-2.5">
          <Avatar role={role} size={26} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium text-ink">{title}</span>
            <span className="truncate text-2xs text-ink-3">{sub}</span>
          </span>
          <span className="rounded-md bg-primary px-2.5 py-1 text-2xs font-semibold text-primary-foreground">{action}</span>
        </span>
      ))}
    </Card>
  );
}

function BranchCard() {
  const rows: [string, string, string, string, boolean][] = [
    ["conclave/be/SPEC-0012", "+214", "−18", t("PR open"), true],
    ["conclave/fe/SPEC-0012", "+96", "−4", t("QA running"), false],
  ];
  return (
    <Card icon={GitBranch} title={t("Every change is a branch")} sub={t("Bots work in their own git worktrees")}>
      {rows.map(([branch, plus, minus, state, ok]) => (
        <span key={branch} aria-hidden className="flex items-center gap-2 rounded-lg bg-subtle p-2.5 font-mono text-xs">
          <GitPullRequest size={14} className="text-ink-2" />
          <span className="min-w-0 flex-1 truncate text-ink">{branch}</span>
          <span className="text-ok">{plus}</span>
          <span className="text-bad">{minus}</span>
          <span className={`rounded-full px-2 py-0.5 font-sans text-2xs font-semibold ${ok ? "bg-ok-soft text-ok" : "bg-primary-soft text-primary-text"}`}>{state}</span>
        </span>
      ))}
      <span className="mt-auto flex items-center gap-2 rounded-lg bg-primary-soft px-3 py-2.5 text-sm font-medium text-primary-text">
        <ShieldCheck size={15} /> {t("Nothing is merged or pushed without you.")}
      </span>
    </Card>
  );
}

const EXTRAS: [LucideIcon, string, string][] = [
  [Activity, t("Live handoff flow"), t("See which bot is on what, in real time.")],
  [Gauge, t("Usage guard"), t("Support bots step down a model when your plan runs low.")],
  [LifeBuoy, t("Guide and tour"), t("Help › Guide explains every screen, any time.")],
];

function Calls() {
  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row">
        <InboxCard />
        <BranchCard />
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {EXTRAS.map(([Icon, title, body]) => (
          <li key={title} className={`flex items-center gap-2.5 p-3 ${CARD}`}>
            <Icon size={16} className="shrink-0 text-ink-2" />
            <span className="flex flex-col">
              <span className="text-sm font-semibold text-ink">{title}</span>
              <span className="text-2xs leading-4 text-ink-3">{body}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

const PAGES: [string, string, () => ReactNode][] = [
  [t("Meet your AI team"), t("Studio gives every repository a team of six bots that write ADRs, specs and code. You are the Product Owner: nothing important happens without your call."), Team],
  [t("From idea to merged code"), t("Write an idea in one sentence. The bots turn it into a decision, a spec and code, and you approve each step before the next one starts."), () => (
    <>
      <Pipeline />
      <GreyZones />
    </>
  )],
  [t("You make the calls"), t("Bots ask before anything that matters. Every decision waits in one inbox, and every change is a branch you review."), Calls],
];

/** Step 3: what Studio does, in three pages, before any repository is touched. */
export function Features({ page, onBack, onNext }: { page: number; onBack: () => void; onNext: () => void }) {
  const [title, intro, Body] = PAGES[page];
  return (
    <section className="flex w-full max-w-[900px] flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Eyebrow page={page} />
        <StepHeader title={title}>{intro}</StepHeader>
      </div>
      <Body />
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <Dots page={page} />
        <span className="flex-1" />
        <NextButton onClick={onNext}>{t("Next")}</NextButton>
      </div>
    </section>
  );
}
