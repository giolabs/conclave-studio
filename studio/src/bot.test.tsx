// Bot detail and team settings (SPEC-0004 task 10).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityFeed } from "./components/ActivityFeed";
import { BotScreen } from "./components/BotScreen";
import { ApiContext } from "./lib/api";
import type { BotLive } from "./lib/bots";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";
import type { Role } from "./lib/types";

function show(role: Role, live?: BotLive) {
  const api = sampleApi();
  render(
    <ApiContext.Provider value={api}>
      <BotScreen role={role} live={live} cards={SAMPLE_BOARD.cards} activity={SAMPLE_BOARD.activity} now={SAMPLE_NOW} />
    </ApiContext.Provider>,
  );
  return api;
}

const idle: BotLive = { status: "idle", action: null, streaming: "", lastText: null, approval: null };

describe("Bot detail", () => {
  it("shows the definition and saves a runtime switch to Codex", async () => {
    const api = show("backend");
    expect(await screen.findByText(/Implements backend tasks/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Claude Code" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Codex" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.calls).toContain("save backend codex"));
    expect(await screen.findByText(/Codex · default model/)).toBeInTheDocument();
  });

  it("assigns a ready task to a coding bot", async () => {
    const api = sampleApi();
    const ready = { id: "SPEC-0003 · T2", title: "Token check", stage: "tasks" as const, holder: "po" as const, implementer: null, status: null, grey_zones: 0, needs_you: true };
    render(
      <ApiContext.Provider value={api}>
        <BotScreen role="frontend" live={undefined} cards={[...SAMPLE_BOARD.cards, ready]} activity={[]} now={SAMPLE_NOW} />
      </ApiContext.Provider>,
    );
    expect(screen.getByRole("button", { name: /Assign task/ })).toBeDisabled();
    fireEvent.change(await screen.findByLabelText("Task to assign"), { target: { value: ready.id } });
    fireEvent.click(screen.getByRole("button", { name: /Assign task/ }));
    await waitFor(() => expect(api.calls).toContain("assign SPEC-0003 · T2 frontend"));
  });

  it("lists the bot's worktrees and removes one", async () => {
    const api = show("backend");
    expect(await screen.findByText("bot/backend/SPEC-0001-t4")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.calls).toContain("remove backend SPEC-0001 · T4"));
    await waitFor(() => expect(screen.queryByText("bot/backend/SPEC-0001-t4")).not.toBeInTheDocument());
  });

  it("passes the PO's answer to an approval request", async () => {
    const live: BotLive = { ...idle, status: "waiting_for_po", action: "asks to editing auth.rs", approval: { requestId: "0", action: "editing auth.rs" } };
    const api = show("backend", live);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.calls).toContain("approve backend 0 true"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument());
  });

  it("stops a running bot", async () => {
    const api = show("tech_lead", { ...idle, status: "working", action: "editing ADR-0005" });
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(api.calls).toContain("stop tech_lead"));
  });

  it("runs a bot that doesn't write code with a message", async () => {
    const api = show("tech_lead");
    fireEvent.change(await screen.findByLabelText("Message to Tech Lead bot"), { target: { value: "Revise ADR-0006" } });
    fireEvent.click(screen.getByRole("button", { name: /Run/ }));
    await waitFor(() => expect(api.calls).toContain("run tech_lead Revise ADR-0006"));
  });
});

describe("Composer", () => {
  it("sends the PO's words to the PM bot", async () => {
    const sent: string[] = [];
    render(<ActivityFeed activity={[]} now={0} onSend={async (t) => void sent.push(t)} />);
    const input = screen.getByLabelText("Message to the PM bot");
    fireEvent.change(input, { target: { value: "Offline mode for the field app" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(sent).toEqual(["Offline mode for the field app"]));
    expect(input).toHaveValue("");
  });
});

describe("Approvals in the Decision inbox", () => {
  it("lists every bot waiting for a yes or no and passes the answer on", async () => {
    const { InboxScreen } = await import("./components/InboxScreen");
    const api = sampleApi();
    const live: BotLive = { ...idle, status: "waiting_for_po", action: "asks to running tests", approval: { requestId: "p1", action: "running tests" } };
    render(
      <ApiContext.Provider value={api}>
        <InboxScreen now={SAMPLE_NOW} onOpen={() => {}} bots={{ tech_lead: live }} />
      </ApiContext.Provider>,
    );
    const approvals = await screen.findByRole("region", { name: "Approvals" });
    expect(approvals).toHaveTextContent("Tech Lead bot asks to running tests");
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(api.calls).toContain("approve tech_lead p1 false"));
  });
});
