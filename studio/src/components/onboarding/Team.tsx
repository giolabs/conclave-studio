import { ShieldCheck } from "lucide-react";
import { ROLES } from "../../lib/format";
import { RUNTIME_NAMES } from "../../lib/onboarding";
import type { BotDef, Runtime } from "../../lib/types";
import { Avatar } from "../Avatar";
import { BackButton, CARD, NextButton, StepHeader } from "./Frame";
import { t } from "../../lib/i18n";

const RUNTIMES: Runtime[] = ["claude", "codex"];

function PoCard() {
  return (
    <div className={`flex items-center gap-3.5 px-[18px] py-4 ${CARD}`}>
      <Avatar role="po" size={40} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[14.5px] font-semibold text-ink">{t("You · Product Owner")}</span>
        <span className="text-[12.5px] leading-[19px] text-ink-2">{t("Decides grey zones, accepts ADRs, marks specs ready and approves \"Asks you\" actions.")}</span>
      </div>
      <span className="flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-needs-po-soft px-2.5 text-[11.5px] font-medium text-needs-po">
        <ShieldCheck size={13} />{" "}{t("Only you can accept")}
      </span>
    </div>
  );
}

/** Which CLI a bot runs on. A runtime that is not signed in cannot be chosen. */
function RuntimeToggle({ def, usable, onChange }: { def: BotDef; usable: Runtime[]; onChange: (runtime: Runtime) => void }) {
  return (
    <div role="group" aria-label={t("Runtime of {0}", ROLES[def.role].name)} className="flex rounded-lg bg-subtle p-0.5">
      {RUNTIMES.map((runtime) => {
        const on = def.runtime === runtime;
        return (
          <button
            key={runtime}
            aria-pressed={on}
            disabled={!on && !usable.includes(runtime)}
            title={usable.includes(runtime) ? undefined : t("{0} is not signed in", RUNTIME_NAMES[runtime])}
            onClick={() => (on ? undefined : onChange(runtime))}
            className={`h-7 flex-1 rounded-md text-xs font-medium disabled:opacity-45 ${on ? "bg-surface text-ink shadow-sm" : "text-ink-2"}`}
          >
            {RUNTIME_NAMES[runtime]}
          </button>
        );
      })}
    </div>
  );
}

function BotCard({ def, usable, onChange }: { def: BotDef; usable: Runtime[]; onChange: (runtime: Runtime) => void }) {
  return (
    <li data-testid={`bot-${def.role}`} className={`flex flex-col gap-3 p-4 ${CARD}`}>
      <div className="flex items-center gap-2.5">
        <Avatar role={def.role} size={32} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13.5px] font-semibold text-ink">{ROLES[def.role].name}</span>
          <span className="truncate font-mono text-[11px] text-ink-3">{def.model ?? t("default model")}</span>
        </span>
      </div>
      <p className="min-h-[38px] text-[12.5px] leading-[19px] text-ink-2">{def.description}</p>
      <RuntimeToggle def={def} usable={usable} onChange={onChange} />
    </li>
  );
}

interface TeamProps {
  repo: string;
  team: BotDef[] | null;
  usable: Runtime[];
  busy: boolean;
  error: string | null;
  onRuntime: (def: BotDef, runtime: Runtime) => void;
  onBack: () => void;
  onFinish: () => void;
}

/** Step 4: the Product Owner and the six bots, each on the runtime the PO picks. */
export function Team({ repo, team, usable, busy, error, onRuntime, onBack, onFinish }: TeamProps) {
  return (
    <section className="flex w-full max-w-[860px] flex-col gap-6">
      <StepHeader title={t("Meet your team")}>{t("Six bots, one Product Owner. Each bot runs on Claude Code unless you switch it to Codex. You can change roles, instructions and tools later in Bot detail.")}</StepHeader>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <PoCard />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">{team?.map((def) => <BotCard key={def.role} def={def} usable={usable} onChange={(runtime) => onRuntime(def, runtime)} />)}</ul>
      <div className="flex items-center gap-2.5 pt-1">
        <BackButton onClick={onBack} />
        <p className="min-w-0 flex-1 truncate text-[11.5px] text-ink-3">{t("Saved to .conclave/team/ in {0}", repo)}</p>
        <NextButton onClick={onFinish} disabled={busy}>
          {t("Open team board")}
        </NextButton>
      </div>
    </section>
  );
}
