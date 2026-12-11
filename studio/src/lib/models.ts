// Models and effort for the team: the types of the Rust `models` module and the names the
// Models screen shows. Rust decides what each bot runs with; this file only describes it.
import type { BotDef, Role, Runtime } from "./types";
import { t } from "./i18n";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export type Template = "max_quality" | "balanced" | "economy";

export interface TeamModel {
  enabled: boolean;
  runtime: Runtime;
  model: string;
  effort: string;
}

export interface Guard {
  enabled: boolean;
  threshold: number;
}

export interface TeamModels {
  template: Template;
  team_model: TeamModel;
  guard: Guard;
}

export interface Choice {
  role: Role;
  runtime: Runtime;
  model: string | null;
  effort: string | null;
  /** own: the bot's file; team: the one-model switch; guard: stepped down by the usage guard. */
  source: "own" | "team" | "guard";
}

export interface PlanPeak {
  runtime: Runtime;
  window: string;
  percent: number;
  resets_at_ms: number | null;
}

export interface ModelsView {
  bots: BotDef[];
  settings: TeamModels;
  /** The template every bot matches; null is Custom. */
  template: Template | null;
  /** For Custom: what each bot changed from `settings.template`. */
  changes: [Role, string[]][];
  choices: Choice[];
  /** The plan window that makes the guard act now. */
  guarding: PlanPeak | null;
  peak: PlanPeak | null;
}

export interface CodexModel {
  model: string;
  display_name: string;
  description: string;
  efforts: string[];
  default_effort: string | null;
  is_default: boolean;
}

/** Claude Code aliases, strongest first. They follow the newest version of each model. */
export const CLAUDE_MODELS: { alias: string; name: string; about: string }[] = [
  { alias: "opus", name: "Opus", about: t("Strongest for decisions, reviews and hard code") },
  { alias: "sonnet", name: "Sonnet", about: t("Fast and strong for most tasks") },
  { alias: "haiku", name: "Haiku", about: t("Lightest: triage, summaries, small edits") },
];

export const TEMPLATES: { id: Template; name: string; about: string; note: string }[] = [
  { id: "max_quality", name: t("Max quality"), about: t("Best model and high effort for every bot."), note: t("Fastest use of your plan") },
  { id: "balanced", name: t("Balanced"), about: t("Opus where decisions and code happen, Sonnet elsewhere."), note: t("Recommended") },
  { id: "economy", name: t("Economy"), about: t("Keeps Opus on the Tech Lead only. Light models for the rest."), note: t("For tight plans") },
];

/** The model and effort a template gives a role. Mirrors `template_choice` in models.rs. */
export function templateChoice(template: Template, role: Role): [string, string] {
  if (template === "max_quality") return ["opus", "high"];
  if (template === "balanced") return role === "tech_lead" ? ["opus", "high"] : role === "backend" ? ["opus", "medium"] : ["sonnet", "medium"];
  if (role === "tech_lead") return ["opus", "medium"];
  if (role === "backend" || role === "frontend") return ["sonnet", "medium"];
  return role === "qa" ? ["sonnet", "low"] : ["haiku", "low"];
}

/** A model's name for people: "Opus" for a Claude alias, Codex's display name, or the id itself. */
export function modelName(model: string | null, codex: CodexModel[] | null): string {
  if (!model) return t("Runtime default");
  const claude = CLAUDE_MODELS.find((m) => m.alias === model);
  if (claude) return claude.name;
  return codex?.find((m) => m.model === model)?.display_name ?? model;
}

export function isClaudeModel(model: string | null): boolean {
  return CLAUDE_MODELS.some((m) => m.alias === model);
}

/** The runtime a model runs on: Claude aliases on Claude Code, anything else on Codex. */
export function runtimeOf(model: string): Runtime {
  return isClaudeModel(model) ? "claude" : "codex";
}

/** `def` moved to another runtime. A Claude alias doesn't go to Codex, and the other way round. */
export function withRuntime(def: BotDef, runtime: Runtime): BotDef {
  if (def.runtime === runtime) return def;
  const keeps = def.model !== null && runtimeOf(def.model) === runtime;
  return { ...def, runtime, model: keeps ? def.model : null };
}

/** The effort levels a bot can pick: Codex models say which they support. */
export function effortsFor(runtime: Runtime, model: string | null, codex: CodexModel[] | null): string[] {
  if (runtime === "claude") return [...EFFORTS];
  const listed = codex?.find((m) => m.model === model)?.efforts;
  return listed?.length ? listed : [...EFFORTS];
}

/** "Backend effort", "PM model": one change from the template. */
export function changeLabel(role: string, field: string): string {
  return field === "model" ? t("{0} model", role) : field === "effort" ? t("{0} effort", role) : t("{0} runtime", role);
}
