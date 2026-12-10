// "If you accept", asking the author about a document, the board's list view and its sprint.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { questionPrompt } from "./components/AskBot";
import { BoardView, sprintDay } from "./components/BoardView";
import { DocumentScreen } from "./components/DocumentScreen";
import { InboxScreen } from "./components/InboxScreen";
import { ApiContext } from "./lib/api";
import type { BotLive, Bots } from "./lib/bots";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";
import type { DocRow } from "./lib/types";

const SPRINT: DocRow = { id: "SPRINT-0001", kind: "sprint", path: "docs/sprints/SPRINT-0001.md", title: "Organizations and invites", status: "active", version: null, grey_zones: 0, rules: 0, verify: 0, start: "2026-12-07", end: "2026-12-18", specs: [] };

describe("If you accept", () => {
  it("lists what accepting changes and how much of the document is clear", async () => {
    render(
      <ApiContext.Provider value={sampleApi()}>
        <InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />
      </ApiContext.Provider>,
    );
    const impact = await screen.findByRole("region", { name: "If you accept" });
    expect(within(impact).getAllByRole("listitem")).toHaveLength(3);
    expect(within(impact).getByText("builds on this decision")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Sections without grey zones" })).toHaveAttribute("aria-valuenow", "3");
    expect(screen.getByText("1 with grey zones")).toBeInTheDocument();
  });
});

describe("Ask the author", () => {
  const answering: BotLive = { status: "idle", action: null, streaming: "", lastText: "Clerk already has organizations.", approval: null };

  it("runs the author bot with the question and shows its answer", async () => {
    const api = sampleApi();
    const show = (bots: Bots) => (
      <ApiContext.Provider value={api}>
        <DocumentScreen id="ADR-0005" bots={bots} />
      </ApiContext.Provider>
    );
    const { rerender } = render(show({ tech_lead: answering }));
    const input = await screen.findByLabelText("Ask Tech Lead bot about ADR-0005");
    // What the bot said before the PO asked is not part of this conversation.
    expect(screen.queryByTestId("bot-answer")).toBeNull();
    fireEvent.change(input, { target: { value: "Why Clerk over Auth0?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(api.calls.some((c) => c.startsWith("run tech_lead Answer the Product Owner's question about ADR-0005"))).toBe(true));
    expect(await screen.findByText("Why Clerk over Auth0?")).toBeInTheDocument();
    rerender(show({ tech_lead: { ...answering, lastText: "Auth0 has no free org tier." } }));
    expect(screen.getByTestId("bot-answer")).toHaveTextContent("Auth0 has no free org tier.");
  });

  it("tells the bot not to edit files, and waits while the bot is busy", async () => {
    const api = sampleApi();
    render(
      <ApiContext.Provider value={api}>
        <DocumentScreen id="ADR-0005" bots={{ tech_lead: { ...answering, status: "working" } }} />
      </ApiContext.Provider>,
    );
    expect(await screen.findByLabelText("Ask Tech Lead bot about ADR-0005")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Explain the rules" })).toBeDisabled();
    const doc = await api.document("ADR-0005");
    expect(questionPrompt(doc, "Why?")).toContain("do not edit any file");
  });
});

describe("Team board: list and sprint", () => {
  it("shows the same cards as a table", () => {
    const opened: string[] = [];
    render(<BoardView cards={SAMPLE_BOARD.cards} layout="list" onOpen={(id) => opened.push(id)} />);
    const table = screen.getByRole("table", { name: "Cards" });
    expect(within(table).getAllByRole("row")).toHaveLength(SAMPLE_BOARD.cards.length + 1);
    const adr = within(table).getByText("ADR-0005").closest("tr")!;
    expect(within(adr).getByText("Needs you")).toBeInTheDocument();
    fireEvent.click(adr);
    // A task has no document to open.
    fireEvent.click(within(table).getByText("SPEC-0002 · T1"));
    expect(opened).toEqual(["ADR-0005"]);
  });

  it("names the active sprint and the day it is on", () => {
    render(<BoardView cards={SAMPLE_BOARD.cards} sprint={SPRINT} now={SAMPLE_NOW} />);
    expect(screen.getByText("Organizations and invites")).toBeInTheDocument();
    expect(screen.getByText("Day 4 of 12")).toBeInTheDocument();
    expect(sprintDay({ ...SPRINT, end: null }, SAMPLE_NOW)).toBeNull();
    expect(sprintDay(SPRINT, Date.UTC(2027, 0, 1))).toBe("Day 12 of 12");
  });
});
