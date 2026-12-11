// Team settings: which runtime, model and tools each bot runs with. Every row is one
// `.conclave/team/<role>.md`; a bot without a file runs on the built-in default.
import { Check, Layers, Pencil, SquareTerminal, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "../lib/api";
import { ROLES } from "../lib/format";
import type { BotDef, Role, Runtime, RuntimeCheck } from "../lib/types";
import { Avatar } from "./Avatar";
import { Toolbar } from "./Toolbar";
import { Pill, Segmented, button, primary } from "./ui";
import { plural, t } from "../lib/i18n";
import { withRuntime } from "../lib/models";

const RUNTIMES: [Runtime, string][] = [
  ["claude", t("Claude Code")],
  ["codex", t("Codex")],
];
const NAMES: Record<Runtime, string> = { claude: t("Claude Code"), codex: t("Codex") };
const field = "h-7 min-w-0 rounded-[9px] border border-line bg-surface px-2.5 font-mono text-[11.5px] text-ink outline-none placeholder:text-ink-3 focus:border-accent";

function ready(checks: RuntimeCheck[] | null, runtime: Runtime): boolean | null {
  const c = checks?.find((x) => x.runtime === runtime);
  return c ? c.installed && c.logged_in : null;
}

/** Whether each CLI can run bots right now, with the way to fix the one that can't. */
function Runtimes({ checks, team, onSetup }: { checks: RuntimeCheck[] | null; team: BotDef[]; onSetup?: () => void }) {
  return (
    <section aria-label={t("Runtimes")} className="flex items-center gap-2.5 border-b border-line px-6 py-3 text-xs">
      {RUNTIMES.map(([runtime, name]) => {
        const ok = ready(checks, runtime);
        const bots = team.filter((d) => d.runtime === runtime).length;
        return (
          <span key={runtime} data-testid={`team-runtime-${runtime}`} className="flex items-center gap-2 rounded-[9px] border border-line bg-surface px-2.5 py-1.5">
            <span className="font-semibold text-ink">{name}</span>
            <span className="text-ink-2">{plural(bots, "{0} bot", "{0} bots")}</span>
            {ok === null ? <Pill tone="idle">{t("Checking")}</Pill> : ok ? <Pill tone="ok"><Check size={10} />{" "}{t("Ready")}</Pill> : <Pill tone="needs-po"><TriangleAlert size={10} />{" "}{t("Not signed in")}</Pill>}
          </span>
        );
      })}
      <span className="flex-1" />
      {onSetup && (
        <button className={button} onClick={onSetup}>
          <SquareTerminal size={13} className="text-ink-2" />{" "}{t("Runtimes and sign-in")}
        </button>
      )}
    </section>
  );
}

interface RowProps {
  def: BotDef;
  /** False when the row's runtime can't run bots right now. */
  usable: boolean | null;
  onSaved: (d: BotDef) => void;
  onOpenBot?: (role: Role) => void;
  onError: (e: string) => void;
}

function BotRow({ def, usable, onSaved, onOpenBot, onError }: RowProps) {
  const api = useApi();
  const [draft, setDraft] = useState(def);
  // Reset while rendering, not in an effect, which could undo an edit made right after mount.
  const [saved, setSaved] = useState(def);
  if (saved !== def) {
    setSaved(def);
    setDraft(def);
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(def);
  const set = (patch: Partial<BotDef>) => setDraft((d) => ({ ...d, ...patch }));
  const name = ROLES[def.role].name;
  return (
    <li aria-label={name} className="flex flex-col gap-2.5 border-b border-line px-6 py-3.5">
      <div className="flex items-center gap-3">
        <Avatar role={def.role} size={28} />
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-[13px] font-semibold text-ink">{name}</span>
          <span className="truncate text-[11.5px] text-ink-2">{def.description}</span>
        </div>
        {usable === false && <Pill tone="needs-po">{t("{0} is not signed in", NAMES[draft.runtime])}</Pill>}
        <span className="font-mono text-[10.5px] text-ink-3">{def.customized ? def.path : "built-in default"}</span>
        {def.effort && <Pill tone="idle" mono>{`${def.model ?? t("default model")} · ${def.effort}`}</Pill>}
        {onOpenBot && (
          <button className={button} onClick={() => onOpenBot(def.role)}>
            <Pencil size={12} className="text-ink-2" />{" "}{t("Instructions")}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2.5 pl-10">
        <Segmented label={t("Runtime of {0}", name)} value={draft.runtime} onChange={(runtime) => setDraft((d) => withRuntime(d, runtime))} options={RUNTIMES} />
        <input aria-label={t("Model of {0}", name)} value={draft.model ?? ""} onChange={(e) => set({ model: e.target.value.trim() || null })} placeholder={t("Runtime default model")} className={`${field} w-[200px]`} />
        <input aria-label={t("Tools of {0}", name)} value={draft.tools.join(", ")} onChange={(e) => set({ tools: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} placeholder={t("Runtime default tools")} className={`${field} flex-1`} />
        <button className={button} disabled={!dirty} onClick={() => setDraft(def)}>
          {t("Discard")}
        </button>
        <button className={primary} disabled={!dirty} onClick={() => api.saveBot(draft).then(onSaved, (e: unknown) => onError(String(e)))}>
          {t("Save")}
        </button>
      </div>
    </li>
  );
}

export function TeamScreen({ onOpenBot, onSetup, onModels }: { onOpenBot?: (role: Role) => void; onSetup?: () => void; onModels?: () => void }) {
  const api = useApi();
  const [team, setTeam] = useState<BotDef[] | null>(null);
  const [checks, setChecks] = useState<RuntimeCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.team().then(setTeam, (e: unknown) => setError(String(e)));
    api.setupCheck().then(setChecks, (e: unknown) => setError(String(e)));
  }, [api]);
  useEffect(load, [load]);
  const saved = (d: BotDef) => setTeam((t) => t?.map((x) => (x.role === d.role ? d : x)) ?? null);
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Team settings")} breadcrumb=".conclave/team">
        {onModels && (
          <button className={button} onClick={onModels}>
            <Layers size={13} className="text-ink-2" />{" "}{t("Models and effort")}
          </button>
        )}
      </Toolbar>
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <Runtimes checks={checks} team={team ?? []} onSetup={onSetup} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center gap-3 border-b border-line px-6 py-3">
          <Avatar role="po" size={28} />
          <div className="flex flex-1 flex-col gap-px">
            <span className="text-[13px] font-semibold text-ink">{t("You")}</span>
            <span className="text-[11.5px] text-ink-2">{t("Product Owner. The only one who accepts ADRs and specs and approves reviewed work.")}</span>
          </div>
          <Pill tone="idle">{t("Human")}</Pill>
        </div>
        <ul aria-label={t("Bots")}>
          {team?.map((d) => (
            <BotRow key={d.role} def={d} usable={ready(checks, d.runtime)} onSaved={saved} onOpenBot={onOpenBot} onError={setError} />
          ))}
        </ul>
        <p className="px-6 py-4 text-[11.5px] text-ink-3">
          {t("Saving writes the bot's file under")}{" "}<code className="font-mono">.conclave/team/</code>{t(", so the team's setup is versioned with the repo. No bot can run")}{" "}<code className="font-mono">conclave accept</code>.
        </p>
      </div>
    </main>
  );
}
