// Models and effort: templates, per-bot model and effort, one model for the team, usage guard.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ModelsScreen } from "./components/models/ModelsScreen";
import { ApiContext } from "./lib/api";
import type { PlanPeak } from "./lib/models";
import { sampleApi } from "./lib/sampleApi";

function show(plan: PlanPeak | null = null) {
  const api = sampleApi(plan);
  render(
    <ApiContext.Provider value={api}>
      <ModelsScreen bots={{ backend: { status: "idle", action: null, streaming: "", lastText: null, approval: null, context: { used: 63_000, window: 100_000 } } }} />
    </ApiContext.Provider>,
  );
  return api;
}

const row = (name: string) => screen.findByRole("listitem", { name });

describe("Models and effort", () => {
  it("starts on Balanced: Opus on Tech Lead and Backend, Sonnet elsewhere", async () => {
    show();
    expect(await screen.findByRole("radio", { name: /Balanced/ })).toHaveAttribute("aria-checked", "true");
    const tl = await row("Tech Lead bot");
    expect(within(tl).getByRole("button", { name: "Model of Tech Lead bot" })).toHaveTextContent("Opus");
    expect(within(tl).getByRole("radio", { name: "high" })).toHaveAttribute("aria-checked", "true");
    expect(within(await row("PM bot")).getByRole("button", { name: "Model of PM bot" })).toHaveTextContent("Sonnet");
    expect(within(await row("Backend bot")).getByText("63% used")).toBeInTheDocument();
  });

  it("applies a template, and one change makes the team Custom", async () => {
    const api = show();
    fireEvent.click(await screen.findByRole("radio", { name: /Economy/ }));
    await waitFor(() => expect(api.calls).toContain("template economy"));
    await waitFor(() => expect(within(screen.getByRole("listitem", { name: "PM bot" })).getByRole("button", { name: "Model of PM bot" })).toHaveTextContent("Haiku"));
    fireEvent.click(within(await row("Backend bot")).getByRole("radio", { name: "high" }));
    await waitFor(() => expect(api.calls).toContain("model backend sonnet high"));
    await waitFor(() => expect(screen.getByRole("radio", { name: /Custom/ })).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByRole("radio", { name: /Custom/ })).toHaveTextContent("1 change: Backend effort");
  });

  it("moves a bot to Codex when a Codex model is picked", async () => {
    const api = show();
    const fe = await row("Frontend bot");
    fireEvent.click(within(fe).getByRole("button", { name: "Model of Frontend bot" }));
    const menu = await screen.findByRole("menu", { name: "Model of Frontend bot" });
    expect(within(menu).getByRole("group", { name: "CODEX" })).toHaveTextContent("switches this bot to Codex");
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /GPT-6.2 Sol/ }));
    await waitFor(() => expect(api.calls).toContain("save frontend codex"));
    await waitFor(() => expect(within(screen.getByRole("listitem", { name: "Frontend bot" })).getByText("Codex")).toBeInTheDocument());
  });

  it("puts the whole team on one model without touching each bot's own", async () => {
    const api = show();
    fireEvent.click(await screen.findByRole("switch", { name: "Use one model for the whole team" }));
    await waitFor(() => expect(api.calls.some((c) => c.startsWith('team models {"template":"balanced","team_model":{"enabled":true'))).toBe(true));
    const pm = await row("PM bot");
    await waitFor(() => expect(within(pm).getByRole("button", { name: "Model of PM bot" })).toHaveTextContent("Opus (team)"));
    expect(within(pm).getByRole("button", { name: "Model of PM bot" })).toBeDisabled();
    expect(api.calls.filter((c) => c.startsWith("save"))).toEqual([]);
  });

  it("steps support bots down while a plan limit is above the guard's threshold", async () => {
    const api = show({ runtime: "claude", window: "five_hour", percent: 84, resets_at_ms: null });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(await screen.findByRole("switch", { name: "Usage guard" }));
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("Claude Code plan at 84% of the 5-hour limit");
    expect(banner).toHaveTextContent("moved PM, Designer and QA one level down");
    expect(within(await row("PM bot")).getByRole("button", { name: "Model of PM bot" })).toHaveTextContent("Haiku");
    expect(within(await row("QA bot")).getByRole("radio", { name: "low" })).toHaveAttribute("aria-checked", "true");
    expect(within(await row("Tech Lead bot")).getByRole("button", { name: "Model of Tech Lead bot" })).toHaveTextContent("Opus");
    fireEvent.click(within(banner).getByRole("button", { name: "Keep full models" }));
    await waitFor(() => expect(api.calls).toContain("keep full models"));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(within(await row("PM bot")).getByRole("button", { name: "Model of PM bot" })).toHaveTextContent("Sonnet");
  });
});
