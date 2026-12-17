import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityFeed } from "./components/ActivityFeed";
import { FlowScreen } from "./components/FlowScreen";
import { InboxScreen } from "./components/InboxScreen";
import { Sidebar } from "./components/Sidebar";
import { BotText } from "./components/shared";
import { ApiContext } from "./lib/api";
import { BOT_EVENT_VERSION, type BotEvent, type Bots, reduce } from "./lib/bots";
import { sampleApi } from "./lib/sampleApi";
import type { Activity, InboxItem } from "./lib/types";

const TASK: InboxItem = {
  card: { id: "SPEC-0001 · T3", title: "Add the done filter", stage: "tasks", holder: "po", implementer: null, status: null, grey_zones: 0, needs_you: true },
  task: { spec_id: "SPEC-0001", spec_title: "Scaffold", verify: "pnpm build" },
  author: "tech_lead",
  questions: [],
  errors: [],
  verify: [],
  since_ms: null,
  impact: [],
  sections: [0, 0],
  unresolved: [],
};

describe("found on a real run", () => {
  it("keeps Discovery questions pending through tool output until the matching request is resolved", () => {
    let bots: Bots = {};
    const send = (event: BotEvent) => { bots = reduce(bots, { v: BOT_EVENT_VERSION, bot: "pm", event }); };
    send({ type: "question_asked", request_id: "first", questions: [] });
    send({ type: "text_delta", text: "A queued update" });
    send({ type: "action_finished", call_id: "unrelated", ok: true, output: "" });
    send({ type: "question_asked", request_id: "second", questions: [] });
    send({ type: "request_resolved", request_id: "other" });
    expect(bots.pm?.status).toBe("waiting_for_po");
    expect(bots.pm?.question?.requestId).toBe("first");
    send({ type: "request_resolved", request_id: "first" });
    expect(bots.pm?.question?.requestId).toBe("second");
    send({ type: "request_resolved", request_id: "second" });
    expect(bots.pm?.question).toBeNull();
    expect(bots.pm?.status).toBe("working");
  });

  it("offers to assign an unassigned task instead of accepting it", async () => {
    const assigned: string[] = [];
    const api = { ...sampleApi(), inbox: async () => [{ ...TASK, task: { ...TASK.task!, proposal: { role: "backend" as const, reason: "The filter starts on the server." } } }], assignTask: async (task: string, role: string) => void assigned.push(`${task} -> ${role}`) };
    render(
      <ApiContext.Provider value={api}>
        <InboxScreen activity={[]} bots={{}} now={0} onOpen={() => {}} />
      </ApiContext.Provider>,
    );
    const group = await screen.findByRole("button", { name: /SPEC-0001 · Scaffold/ });
    expect(group).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    fireEvent.change(screen.getByRole("searchbox", { name: "Find decisions" }), { target: { value: "done filter" } });
    expect(group).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("pnpm build")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Backend bot" })).toBeChecked();
    expect(screen.getByText("The filter starts on the server.")).toBeInTheDocument();
    expect(assigned).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm assignment" }));
    await waitFor(() => expect(assigned).toEqual(["SPEC-0001 · T3 -> backend"]));
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("renders a bot's markdown instead of showing the marks", () => {
    render(<BotText testId="t" text={"**R-0002-1** uses `node:sqlite`"} />);
    expect(screen.getByTestId("t")).toHaveTextContent("R-0002-1 uses node:sqlite");
    expect(screen.getByText("R-0002-1").tagName).toBe("STRONG");
  });

  it("shows the team working live on the handoff flow", () => {
    const activity: Activity[] = [{ handoff: { from: "po", to: "backend", artifact: "SPEC-0001 · T2", stage: "tasks", note: null, at_ms: 1000 }, title: "Add the reopen route" }];
    const bots = { backend: { status: "working" as const, action: "editing server.js", streaming: "Adding the **route**", lastText: null, approval: null } };
    const { rerender } = render(<FlowScreen activity={activity} bots={bots} now={2000} repo="taskline" />);
    expect(screen.getByText("Live · 1 working")).toBeInTheDocument();
    expect(screen.getByTestId("edge-po-backend")).toHaveAttribute("data-state", "live");
    expect(screen.getByTestId("node-backend")).toHaveAttribute("data-live", "true");
    const row = screen.getByTestId("live-backend");
    expect(row).toHaveTextContent("editing server.js");
    expect(row).toHaveTextContent("SPEC-0001 · T2");
    expect(row).toHaveTextContent("Adding the route");

    rerender(<FlowScreen activity={activity} bots={{}} now={2000} repo="taskline" />);
    expect(screen.getByText("Live · idle")).toBeInTheDocument();
    expect(screen.getByTestId("edge-po-backend")).not.toHaveAttribute("data-state", "live");
    expect(screen.getByText(/Nobody is working/)).toBeInTheDocument();
  });

  it("folds a long bot message in the activity feed and renders its markdown", () => {
    const long = `**Done.** ${"The filter is in place. ".repeat(20)}`;
    const bots = { backend: { status: "idle" as const, action: null, streaming: "", lastText: long, approval: null } };
    render(<ActivityFeed activity={[]} now={0} bots={bots} />);
    const item = screen.getByTestId("live-backend");
    expect(item).toHaveTextContent("Done.");
    expect(item).not.toHaveTextContent("**");
    const more = screen.getByRole("button", { name: "Show more" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Message to the PM bot")).toBeInTheDocument();
  });

  it("meters each runtime's context window from the bot events", () => {
    const send = (bots: Bots, bot: "backend" | "tech_lead", used_tokens: number | null, window_tokens: number | null) =>
      reduce(bots, { v: 4, bot, event: { type: "context_usage", used_tokens, window_tokens } });
    // Claude Code reports the tokens during the turn and the window when it ends; Codex both at once.
    let bots = send({}, "tech_lead", 150_000, null);
    expect(bots.tech_lead?.context).toEqual({ used: 150_000, window: null });
    bots = send(bots, "tech_lead", null, 200_000);
    bots = send(bots, "backend", 18_420, 272_000);
    render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={bots} screen="board" onNavigate={() => {}} runtimes={{ tech_lead: "claude", pm: "claude", backend: "codex" }} />);
    const meters = within(screen.getByRole("region", { name: "Usage" }));
    expect(meters.getByText("150k / 200k · 75%")).toBeInTheDocument();
    expect(meters.getByText("18k / 272k · 7%")).toBeInTheDocument();
    expect(meters.getByRole("meter", { name: "Claude Code" })).toHaveAttribute("aria-valuenow", "75");

    // A new session starts empty but keeps the model's window.
    bots = reduce(bots, { v: 4, bot: "tech_lead", event: { type: "session_started", session_id: "s2", model: null } });
    expect(bots.tech_lead?.context).toEqual({ used: null, window: 200_000 });
  });

  it("says so when a runtime has not run yet", () => {
    render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={{}} screen="board" onNavigate={() => {}} runtimes={{ backend: "codex" }} />);
    expect(screen.getAllByText("No run yet")).toHaveLength(2);
  });

  it("tells a signed-in runtime with no run apart from one that is not signed in", () => {
    const check = (runtime: "claude" | "codex", logged_in: boolean) => ({ runtime, installed: true, version: "1.0.0", logged_in, detail: null, fix: null });
    render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={{}} screen="board" onNavigate={() => {}} runtimes={{ backend: "codex" }} accounts={[check("claude", true), check("codex", false)]} />);
    expect(screen.getByText("Signed in · no run yet")).toBeInTheDocument();
    expect(screen.getByText("Not signed in")).toBeInTheDocument();
  });

  it("shows the account's plan limits per runtime", () => {
    const now = Date.UTC(2026, 11, 11, 1, 0);
    let bots: Bots = reduce({}, { v: 4, bot: "tech_lead", event: { type: "plan_usage", window: "five_hour", used_percent: 82, resets_at_ms: now + 2 * 3_600_000, status: "warning" } });
    bots = reduce(bots, { v: 4, bot: "pm", event: { type: "plan_usage", window: "seven_day", used_percent: null, resets_at_ms: null, status: "allowed" } });
    bots = reduce(bots, { v: 4, bot: "backend", event: { type: "plan_usage", window: "five_hour", used_percent: 100, resets_at_ms: null, status: "rejected" } });
    render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={bots} screen="board" onNavigate={() => {}} runtimes={{ tech_lead: "claude", pm: "claude", backend: "codex" }} now={now} />);
    const claude = within(screen.getByTestId("usage-claude"));
    expect(claude.getByTestId("plan-five_hour")).toHaveTextContent(/5-hour limit\s*82% · resets/);
    expect(claude.getByRole("meter", { name: "5-hour limit" })).toHaveAttribute("aria-valuenow", "82");
    expect(claude.getByTestId("plan-seven_day")).toHaveTextContent("Weekly limitOK");
    expect(within(screen.getByTestId("usage-codex")).getByTestId("plan-five_hour")).toHaveTextContent("100%");
  });
});

describe("A bot's questions", () => {
  it("wait for the PO, and end when the tool call finishes", () => {
    const questions = [{ question: "Which store?", header: "Store", options: [{ label: "Postgres", description: "" }], multiSelect: false }];
    let bots: Bots = reduce({}, { v: 5, bot: "pm", event: { type: "question_asked", request_id: "p1", questions } });
    expect(bots.pm?.status).toBe("waiting_for_po");
    expect(bots.pm?.question).toEqual({ requestId: "p1", questions });
    bots = reduce(bots, { v: 5, bot: "pm", event: { type: "action_finished", call_id: "c1", ok: true, output: "" } });
    expect(bots.pm?.question).toBeNull();
  });
});
