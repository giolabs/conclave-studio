// Bot detail and team settings (SPEC-0004 task 10).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActivityFeed } from "./components/ActivityFeed";
import { BotScreen } from "./components/BotScreen";
import { ApiContext } from "./lib/api";
import { reduce, type BotLive } from "./lib/bots";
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

  it("opens the pending permission from Bot detail without approving it there", async () => {
    const live: BotLive = { ...idle, status: "waiting_for_po", approval: {
      requestId: "0", action: "Edit files", details: { kind: "edit_file", path: "src/auth.rs" }, reason: null,
    } };
    const api = sampleApi();
    const review = vi.fn();
    render(<ApiContext.Provider value={api}><BotScreen role="backend" live={live} cards={[]} activity={[]} now={0}
      onPermission={review} /></ApiContext.Provider>);
    fireEvent.click(await screen.findByRole("button", { name: "Review a permission" }));
    expect(review).toHaveBeenCalledWith({ role: "backend", id: "0", sessionId: undefined });
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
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
    const command = "grep -nE 'check|lint|test' harness/fsh.toml";
    const bots = reduce({}, { v: 7, bot: "tech_lead", event: { type: "approval_requested", request_id: "p1",
      action: { kind: "command", command }, reason: "Read the verification rules" } });
    render(
      <ApiContext.Provider value={api}>
        <InboxScreen now={SAMPLE_NOW} onOpen={() => {}} bots={bots} />
      </ApiContext.Provider>,
    );
    const approvals = await screen.findByRole("region", { name: "Approvals" });
    expect(approvals).toHaveTextContent("Tech Lead bot asks to Run a shell command");
    expect(within(approvals).getByLabelText("Requested operation").textContent).toBe(command);
    expect(approvals).toHaveTextContent("Read the verification rules");
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(api.calls).toContain("approve tech_lead p1 false"));
  });
});

describe("Questions from a bot in the Decision inbox", () => {
  const questions = [
    { question: "Which store should ideas use?", header: "Store", options: [{ label: "Postgres", description: "Shared, needs a server" }, { label: "SQLite", description: "One file" }], multiSelect: false },
    { question: "Which exports?", header: "Export", options: [{ label: "PDF", description: "" }, { label: "CSV", description: "" }], multiSelect: true },
  ];

  async function ask() {
    const { InboxScreen } = await import("./components/InboxScreen");
    const api = sampleApi();
    const live: BotLive = { ...idle, status: "waiting_for_po", action: "asks you a question", question: { requestId: "p7", questions } };
    render(
      <ApiContext.Provider value={api}>
        <InboxScreen now={SAMPLE_NOW} onOpen={() => {}} bots={{ pm: live }} />
      </ApiContext.Provider>,
    );
    await screen.findByRole("region", { name: "Questions from the bots" });
    return api;
  }

  it("shows the questions and options, and sends the answers only when all are answered", async () => {
    const api = await ask();
    expect(within(screen.getByRole("region", { name: "Questions from the bots" })).getByText("Which store should ideas use?")).toBeInTheDocument();
    expect(screen.getByText("Shared, needs a server")).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Send answer" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /SQLite/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /PDF/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /CSV/ }));
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(api.calls).toContain(`answer pm p7 ${JSON.stringify({ "Which store should ideas use?": "SQLite", "Which exports?": "PDF, CSV" })}`));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Questions from the bots" })).not.toBeInTheDocument());
  });

  it("takes the PO's own words over the options, and can decline to answer", async () => {
    const api = await ask();
    fireEvent.change(screen.getByRole("textbox", { name: "Your own answer to: Which store should ideas use?" }), { target: { value: "Whatever the team uses" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Your own answer to: Which exports?" }), { target: { value: "None for now" } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(api.calls.some((c) => c.includes("Whatever the team uses") && c.includes("None for now"))).toBe(true));
  });

  it("declines when the PO chooses not to answer", async () => {
    const api = await ask();
    fireEvent.click(screen.getByRole("button", { name: "Don't answer" }));
    await waitFor(() => expect(api.calls).toContain("approve pm p7 false"));
  });
});
