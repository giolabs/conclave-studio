// The Models screen's data for the browser preview and tests. The app gets it from Rust
// (models.rs); this follows the same rules on the sample team.
import { type Choice, type CodexModel, EFFORTS, type ModelsView, type PlanPeak, type Template, type TeamModels, templateChoice } from "./models";
import type { BotDef } from "./types";

export const SAMPLE_CODEX_MODELS: CodexModel[] = [
  { model: "gpt-6.2-astra", display_name: "GPT-6.2 Astra", description: "Hardest end-to-end work", efforts: [...EFFORTS], default_effort: "medium", is_default: false },
  { model: "gpt-6.2-sol", display_name: "GPT-6.2 Sol", description: "Everyday coding", efforts: [...EFFORTS], default_effort: "medium", is_default: true },
  { model: "gpt-6-luna", display_name: "GPT-6 Luna", description: "Most efficient, high-volume tasks", efforts: ["low", "medium", "high"], default_effort: "low", is_default: false },
];

export const SAMPLE_TEAM_MODELS: TeamModels = {
  template: "balanced",
  team_model: { enabled: false, runtime: "claude", model: "opus", effort: "high" },
  guard: { enabled: false, threshold: 80 },
};

function differences(def: BotDef, template: Template): string[] {
  const [model, effort] = templateChoice(template, def.role);
  const out: string[] = [];
  if (def.runtime !== "claude") out.push("runtime");
  if (def.model !== model) out.push("model");
  if (def.effort !== effort) out.push("effort");
  return out;
}

const SUPPORT = ["pm", "designer", "qa"];
const LIGHTER = ["haiku", "sonnet", "opus"];

function lower(list: readonly string[], value: string | null, floor: string): string | null {
  const at = value === null ? -1 : list.indexOf(value);
  return at > Math.max(0, list.indexOf(floor)) ? list[at - 1] : value;
}

function choose(def: BotDef, settings: TeamModels, guarding: PlanPeak | null): Choice {
  const tm = settings.team_model;
  if (tm.enabled) return { role: def.role, runtime: tm.runtime, model: tm.model, effort: tm.effort, source: "team" };
  const own: Choice = { role: def.role, runtime: def.runtime, model: def.model, effort: def.effort, source: "own" };
  if (!guarding || !SUPPORT.includes(def.role) || guarding.runtime !== def.runtime) return own;
  const model = def.runtime === "claude" ? lower(LIGHTER, def.model, templateChoice("economy", def.role)[0]) : def.model;
  const effort = lower(EFFORTS, def.effort, "low");
  return model === own.model && effort === own.effort ? own : { ...own, model, effort, source: "guard" };
}

/** What the Models screen shows for `bots`, with `peak` as the fullest plan window reported. */
export function sampleModelsView(bots: BotDef[], settings: TeamModels, peak: PlanPeak | null, keptFull: boolean): ModelsView {
  const guarding = settings.guard.enabled && !keptFull && peak && peak.percent > settings.guard.threshold ? peak : null;
  const matches = (tpl: Template) => bots.every((d) => differences(d, tpl).length === 0);
  const template = (["max_quality", "balanced", "economy"] as Template[]).find(matches) ?? null;
  const changes = bots.map((d) => [d.role, differences(d, settings.template)] as [BotDef["role"], string[]]).filter(([, c]) => c.length > 0);
  return { bots, settings, template, changes, choices: bots.map((d) => choose(d, settings, guarding)), guarding, peak };
}
