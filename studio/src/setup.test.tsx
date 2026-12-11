// Setup screen, and pause and resume (SPEC-0004 scope; ADR-0003 question 3).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BotScreen } from "./components/BotScreen";
import { SetupScreen } from "./components/SetupScreen";
import { Sidebar } from "./components/Sidebar";
import { ApiContext } from "./lib/api";
import { type BotLive, type Bots, type Envelope, reduce } from "./lib/bots";
import { SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";
import type { RuntimeCheck } from "./lib/types";

const idle: BotLive = { status: "idle", action: null, streaming: "", lastText: null, approval: null };

function env(event: Envelope["event"]): Envelope {
  return { v: 4, bot: "backend", event };
}

describe("Setup screen", () => {
  it("shows each runtime, and the command to run for the one that is not ready", async () => {
    const api = sampleApi();
    let continued = false;
    render(
      <ApiContext.Provider value={api}>
        <SetupScreen onContinue={() => (continued = true)} />
      </ApiContext.Provider>,
    );
    const claude = await screen.findByTestId("runtime-claude");
    expect(claude).toHaveTextContent("Ready");
    const codex = screen.getByTestId("runtime-codex");
    expect(codex).toHaveTextContent("Not signed in");
    expect(within(codex).getByText("codex login")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(continued).toBe(true);
  });

  it("checks again on demand and offers to go on without bots when nothing is ready", async () => {
    const api = sampleApi();
    const missing: RuntimeCheck = { runtime: "claude", installed: false, version: null, logged_in: false, detail: "claude CLI not found", fix: "npm install -g @anthropic-ai/claude-code" };
    let calls = 0;
    api.setupCheck = async () => {
      calls += 1;
      return [missing];
    };
    render(
      <ApiContext.Provider value={api}>
        <SetupScreen onContinue={() => {}} />
      </ApiContext.Provider>,
    );
    expect(await screen.findByText("Not installed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue without bots" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Check again/ }));
    await waitFor(() => expect(calls).toBe(2));
  });
});

describe("Pause and resume", () => {
  it("keeps the status to return to while a bot is paused", () => {
    let bots: Bots = {};
    for (const e of [env({ type: "thinking" }), env({ type: "action_started", call_id: "1", action: { kind: "command", command: "cargo test" } }), env({ type: "paused" })]) bots = reduce(bots, e);
    expect(bots.backend?.status).toBe("paused");
    expect(bots.backend?.action).toBe("running tests");
    bots = reduce(bots, env({ type: "resumed" }));
    expect(bots.backend?.status).toBe("working");
  });

  it("pauses and resumes one bot from Bot detail", async () => {
    const api = sampleApi();
    const ui = (live: BotLive) => (
      <ApiContext.Provider value={api}>
        <BotScreen role="backend" live={live} cards={[]} activity={[]} now={SAMPLE_NOW} />
      </ApiContext.Provider>
    );
    const { rerender } = render(ui({ ...idle, status: "working", action: "running tests" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    await waitFor(() => expect(api.calls).toContain("pause backend"));
    rerender(ui({ ...idle, status: "paused", action: "running tests", before: "working" }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(api.calls).toContain("resume backend"));
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
  });

  it("pauses every running bot from the sidebar, and resumes them", () => {
    const asked: boolean[] = [];
    const side = (bots: Bots) => <Sidebar repo="acme" path="/repo" inbox={0} bots={bots} screen="board" onNavigate={() => {}} onPauseAll={(p) => asked.push(p)} />;
    const { rerender } = render(side({}));
    expect(screen.queryByRole("button", { name: /Pause all/ })).toBeNull();
    rerender(side({ backend: { ...idle, status: "working" }, qa: { ...idle, status: "paused" } }));
    fireEvent.click(screen.getByRole("button", { name: /Pause all/ }));
    rerender(side({ backend: { ...idle, status: "paused", action: "running tests" }, qa: { ...idle, status: "paused" } }));
    expect(screen.getByTestId("status-backend")).toHaveTextContent("Paused");
    fireEvent.click(screen.getByRole("button", { name: /Resume all/ }));
    expect(asked).toEqual([true, false]);
  });

  it("offers setup when a run is blocked", async () => {
    let opened = false;
    render(
      <ApiContext.Provider value={sampleApi()}>
        <BotScreen role="pm" live={{ ...idle, status: "blocked", action: "claude CLI not found" }} cards={[]} activity={[]} now={SAMPLE_NOW} onSetup={() => (opened = true)} />
      </ApiContext.Provider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Open setup/ }));
    expect(opened).toBe(true);
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });

  it("continues the conversation of a run cut off by closing the app", async () => {
    const api = sampleApi();
    const env = (event: Envelope["event"]): Envelope => ({ v: 5, bot: "pm", event });
    const bots = [
      env({ type: "session_started", session_id: "s-42", model: null }),
      env({ type: "turn_completed", ok: false, summary: "Conclave Studio closed while this run was working. Its conversation is kept: continue it from Bot detail.", duration_ms: null, cost_usd: null }),
    ].reduce(reduce, {} as Bots);
    expect(bots.pm?.sessionId).toBe("s-42");
    render(
      <ApiContext.Provider value={api}>
        <BotScreen role="pm" live={bots.pm} cards={[]} activity={[]} now={SAMPLE_NOW} />
      </ApiContext.Provider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Conclave Studio closed");
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(api.calls.some((c) => c.startsWith("continue pm Conclave Studio was closed"))).toBe(true));
  });
});
