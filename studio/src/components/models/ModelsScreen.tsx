// Models and effort: a template for the whole team, one model for everyone, the usage guard,
// and each bot's own model and effort. Each bot's choice is saved in its .conclave/team/<role>.md,
// the team-wide ones in .conclave/team/models.toml.
import { Gauge, Layers } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "../../lib/api";
import { type Bots, fullness } from "../../lib/bots";
import { ROLES } from "../../lib/format";
import { type Choice, type CodexModel, type ModelsView, TEMPLATES, type Template, type TeamModels, changeLabel, effortsFor, modelName } from "../../lib/models";
import type { BotDef, Role, Runtime } from "../../lib/types";
import { Avatar } from "../Avatar";
import { Toolbar } from "../Toolbar";
import { windowName } from "../ui";
import { plural, t } from "../../lib/i18n";
import { ModelPicker } from "./ModelPicker";

const SHORT: Record<Exclude<Role, "po">, string> = { pm: t("PM"), tech_lead: t("Tech Lead"), backend: t("Backend"), frontend: t("Frontend"), designer: t("Designer"), qa: t("QA") };
const BLURB: Record<Exclude<Role, "po">, string> = { pm: t("ideas → specs"), tech_lead: t("ADRs, reviews"), backend: t("code + PRs"), frontend: t("code + PRs"), designer: t("screens, tokens"), qa: t("scenarios") };
const RUNTIME_NAMES: Record<Runtime, string> = { claude: t("Claude Code"), codex: t("Codex") };
const TEMPLATE_NAMES: Record<Template, string> = Object.fromEntries(TEMPLATES.map((x) => [x.id, x.name])) as Record<Template, string>;

const short = (role: Role) => SHORT[role as Exclude<Role, "po">];

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button role="switch" aria-label={label} aria-checked={on} onClick={() => onChange(!on)} className={`relative h-5 w-[34px] shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-line-strong"}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${on ? "left-4" : "left-0.5"}`} />
    </button>
  );
}

function Templates({ view, onPick }: { view: ModelsView; onPick: (t: Template) => void }) {
  const current = view.template ?? "custom";
  const changes = view.changes.flatMap(([role, fields]) => fields.map((f) => changeLabel(short(role), f)));
  const cards = [...TEMPLATES, { id: "custom" as const, name: t("Custom"), about: t("Your own mix. Changing any bot switches to Custom."), note: changes.length ? `${plural(changes.length, "{0} change", "{0} changes")}: ${changes.join(", ")}` : "—" }];
  return (
    <div role="radiogroup" aria-label={t("Templates")} className="grid grid-cols-4 gap-2.5">
      {cards.map((c) => (
        <button key={c.id} role="radio" aria-checked={current === c.id} disabled={c.id === "custom"} onClick={() => c.id !== "custom" && onPick(c.id)} className={`flex flex-col gap-1.5 rounded-xl border px-3.5 py-3 text-left ${current === c.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong"}`}>
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            <Layers size={13} className={current === c.id ? "text-accent" : "text-ink-3"} />
            {c.name}
          </span>
          <span className="text-[11.5px] leading-[1.4] text-ink-2">{c.about}</span>
          <span className={`truncate text-[11px] ${current === c.id ? "font-medium text-accent-text" : "text-ink-3"}`} title={c.note}>{c.note}</span>
        </button>
      ))}
    </div>
  );
}

function EffortSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-7 rounded-[9px] border border-line bg-surface px-2 text-[12px] text-ink">
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function TeamModelRow({ settings, codex, onSave }: { settings: TeamModels; codex: CodexModel[] | null; onSave: (s: TeamModels) => void }) {
  const tm = settings.team_model;
  const set = (patch: Partial<TeamModels["team_model"]>) => onSave({ ...settings, team_model: { ...tm, ...patch } });
  return (
    <div className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${tm.enabled ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
      <Switch label={t("Use one model for the whole team")} on={tm.enabled} onChange={(enabled) => set({ enabled })} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] font-semibold text-ink">{t("Use one model for the whole team")}</span>
        <span className="text-[11.5px] text-ink-2">{tm.enabled ? t("Every bot runs on this model and effort. Templates and per-bot choices are kept for when you turn it off.") : t("Off: each bot uses its own model from the table below.")}</span>
      </div>
      {tm.enabled && (
        <>
          <ModelPicker label={t("Team model")} value={tm.model} runtime={tm.runtime} codex={codex} onPick={(model, runtime) => set({ model, runtime })} />
          <EffortSelect label={t("Team effort")} value={tm.effort} options={effortsFor(tm.runtime, tm.model, codex)} onChange={(effort) => set({ effort })} />
        </>
      )}
    </div>
  );
}

function GuardRow({ settings, onSave }: { settings: TeamModels; onSave: (s: TeamModels) => void }) {
  const g = settings.guard;
  const set = (patch: Partial<TeamModels["guard"]>) => onSave({ ...settings, guard: { ...g, ...patch } });
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <Switch label={t("Usage guard")} on={g.enabled} onChange={(enabled) => set({ enabled })} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink"><Gauge size={13} className="text-ink-3" />{t("Usage guard")}</span>
        <span className="text-[11.5px] text-ink-2">{t("Above {0}% of a plan limit, step support bots down one level. Tech Lead and Backend never change.", g.threshold)}</span>
      </div>
      <select aria-label={t("Guard threshold")} value={g.threshold} onChange={(e) => set({ threshold: Number(e.target.value) })} className="h-7 rounded-[9px] border border-line bg-surface px-2 text-[12px] text-ink">
        {[70, 80, 90].map((v) => <option key={v} value={v}>{t("at {0}%", v)}</option>)}
      </select>
    </div>
  );
}

function listNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : t("{0} and {1}", names.slice(0, -1).join(", "), names[names.length - 1]);
}

function GuardBanner({ view, onKeep }: { view: ModelsView; onKeep: () => void }) {
  const peak = view.guarding;
  if (!peak) return null;
  const moved = view.choices.filter((c) => c.source === "guard").map((c) => short(c.role));
  const reset = peak.resets_at_ms ? ` · ${t("resets at {0}", new Date(peak.resets_at_ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))}` : "";
  const template = view.template ? TEMPLATE_NAMES[view.template] : t("Custom");
  return (
    <div role="status" className="flex items-center gap-3 rounded-xl border border-needs-po bg-needs-po-soft px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[12.5px] font-semibold text-ink">{t("{0} plan at {1}% of the {2}", RUNTIME_NAMES[peak.runtime], Math.round(peak.percent), windowName(peak.window))}{reset}</span>
        <span className="text-[11.5px] text-ink-2">{moved.length ? t("Usage guard moved {0} one level down until the reset. Your {1} template comes back on its own.", listNames(moved), template) : t("Support bots are already on their lightest level.")}</span>
      </div>
      <button onClick={onKeep} className="h-7 shrink-0 rounded-[9px] border border-line bg-surface px-3 text-[12px] font-medium text-ink hover:bg-hover">{t("Keep full models")}</button>
    </div>
  );
}

function Efforts({ label, value, options, guarded, disabled, onChange }: { label: string; value: string | null; options: string[]; guarded: boolean; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-7 items-center rounded-[9px] bg-hover p-0.5">
      {options.map((o) => (
        <button key={o} role="radio" aria-checked={value === o} disabled={disabled} onClick={() => onChange(o)} className={`h-full rounded-[7px] px-2 text-[11px] disabled:cursor-default ${value === o ? (guarded ? "bg-needs-po font-semibold text-white" : "bg-accent font-semibold text-on-accent") : "text-ink-2 hover:text-ink"}`}>
          {o}
        </button>
      ))}
    </div>
  );
}

interface RowProps {
  def: BotDef;
  choice: Choice | undefined;
  codex: CodexModel[] | null;
  codexError: string | null;
  context: number | null;
  onSave: (def: BotDef) => void;
}

function BotRow({ def, choice, codex, codexError, context, onSave }: RowProps) {
  const name = ROLES[def.role].name;
  const team = choice?.source === "team";
  const guarded = choice?.source === "guard";
  const runtime = choice?.runtime ?? def.runtime;
  const model = choice?.model ?? def.model;
  return (
    <li aria-label={name} className="grid grid-cols-[200px_120px_180px_1fr_120px] items-center gap-3 border-t border-line px-4 py-2.5">
      <span className="flex min-w-0 items-center gap-2.5">
        <Avatar role={def.role} size={26} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[12.5px] font-semibold text-ink">{name}</span>
          <span className="truncate text-[11px] text-ink-3">{BLURB[def.role as Exclude<Role, "po">]}</span>
        </span>
      </span>
      <span className="text-[12px] text-ink-2">{RUNTIME_NAMES[runtime]}</span>
      <ModelPicker label={t("Model of {0}", name)} value={model} runtime={runtime} codex={codex} codexError={codexError} disabled={team} suffix={team ? t("(team)") : undefined} guarded={guarded} onPick={(m, rt) => onSave({ ...def, model: m, runtime: rt })} />
      <Efforts label={t("Effort of {0}", name)} value={choice?.effort ?? def.effort} options={effortsFor(runtime, model, codex)} guarded={guarded} disabled={team} onChange={(effort) => onSave({ ...def, effort })} />
      <span className="flex items-center gap-2">
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-hover">{context !== null && <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(2, context * 100)}%` }} />}</span>
        <span className="font-mono text-[10.5px] text-ink-3">{context === null ? "—" : t("{0}% used", Math.round(context * 100))}</span>
      </span>
    </li>
  );
}

function useCodexModels() {
  const api = useApi();
  const [codex, setCodex] = useState<CodexModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.codexModels().then(setCodex, (e: unknown) => setError(String(e)));
  }, [api]);
  return { codex, codexError: error };
}

export function ModelsScreen({ bots }: { bots: Bots }) {
  const api = useApi();
  const [view, setView] = useState<ModelsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { codex, codexError } = useCodexModels();
  const fail = (e: unknown) => setError(String(e));
  const load = useCallback(() => {
    api.teamModels().then(setView, (e: unknown) => setError(String(e)));
  }, [api]);
  const guardPlans = JSON.stringify(Object.values(bots).map((b) => b?.plan));
  // A new plan report can start or end the guard: read the team's state again.
  useEffect(load, [load, guardPlans]);
  const saveBot = (def: BotDef) => api.saveBot(def).then(load, fail);
  const saveTeam = (s: TeamModels) => api.saveTeamModels(s).then(setView, fail);
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Models and effort")} breadcrumb={t("team / models")} />
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {view && (
          <div className="mx-auto flex max-w-[1000px] flex-col gap-3.5 px-6 py-5">
            <p className="text-[12.5px] text-ink-2">{t("Pick a template for the whole team, then fine-tune any bot. Strong models stay where a wrong call is expensive: decisions, reviews and code.")}</p>
            <Templates view={view} onPick={(tpl) => api.applyTemplate(tpl).then(setView, fail)} />
            <TeamModelRow settings={view.settings} codex={codex} onSave={saveTeam} />
            <GuardRow settings={view.settings} onSave={saveTeam} />
            <GuardBanner view={view} onKeep={() => api.keepFullModels().then(setView, fail)} />
            <section aria-label={t("Bots")} className="rounded-xl border border-line bg-surface">
              <div className="grid grid-cols-[200px_120px_180px_1fr_120px] gap-3 px-4 py-2 text-[11px] font-medium text-ink-3">
                <span>{t("Bot")}</span><span>{t("Runtime")}</span><span>{t("Model")}</span><span>{t("Effort")}</span><span>{t("Context")}</span>
              </div>
              <ul>
                {view.bots.map((d) => (
                  <BotRow key={d.role} def={d} choice={view.choices.find((c) => c.role === d.role)} codex={codex} codexError={codexError} context={fullness(bots[d.role]?.context)} onSave={saveBot} />
                ))}
              </ul>
            </section>
            <p className="text-[11.5px] text-ink-3">{t("Models come from each CLI: Claude Code aliases (opus, sonnet, haiku) track the newest version; Codex models are read from codex app-server.")}</p>
            {view.settings.team_model.enabled && <p className="text-[11.5px] text-ink-3">{t("With one model, every bot runs on {0} with {1}.", RUNTIME_NAMES[view.settings.team_model.runtime], modelName(view.settings.team_model.model, codex))}</p>}
          </div>
        )}
      </div>
    </main>
  );
}
