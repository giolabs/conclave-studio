// The bots' kept conversations in the live feed and Bot detail.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BotScreen } from "./components/BotScreen";
import { Feed } from "./components/flow/Feed";
import { ApiContext } from "./lib/api";
import { type HistoryEntry, keeps } from "./lib/history";
import { cardNotices } from "./lib/notices";
import { SAMPLE_BOARD, SAMPLE_HISTORY, SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";

describe("Bot conversations", () => {
  it("keeps messages and actions but not deltas or usage", () => {
    expect(keeps({ type: "text", text: "x" })).toBe(true);
    expect(keeps({ type: "text_delta", text: "x" })).toBe(false);
    expect(keeps({ type: "context_usage", used_tokens: 1, window_tokens: 2 })).toBe(false);
  });

  it("shows earlier messages in the live feed, newest first, after a restart with nobody working", () => {
    render(<Feed activity={[]} history={SAMPLE_HISTORY} bots={{}} now={SAMPLE_NOW} />);
    const said = screen.getAllByTestId("feed-said");
    expect(said).toHaveLength(SAMPLE_HISTORY.length);
    expect(within(said[0]).getByText(/ADR-0005 is ready for you/)).toBeInTheDocument();
    expect(within(said[said.length - 1]).getByText("started a run")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /For you/ }));
    expect(screen.queryAllByTestId("feed-said")).toHaveLength(0);
  });

  it("shows only this bot's conversation in Bot detail", () => {
    render(
      <ApiContext.Provider value={sampleApi()}>
        <BotScreen role="pm" live={undefined} cards={SAMPLE_BOARD.cards} activity={[]} history={SAMPLE_HISTORY} now={SAMPLE_NOW} />
      </ApiContext.Provider>,
    );
    const conversation = screen.getByRole("region", { name: "Conversation" });
    expect(within(conversation).getAllByTestId("said")).toHaveLength(3);
    expect(within(conversation).getByText(/I wrote IDEA-0014/)).toBeInTheDocument();
    expect(within(conversation).queryByText(/ADR-0005 is ready/)).not.toBeInTheDocument();
  });
});

describe("Asking the author keeps the conversation", () => {
  it("shows the last exchanges about the document from the kept conversation", async () => {
    const { DocumentScreen } = await import("./components/DocumentScreen");
    const asked = (at: number, text: string, about: string): HistoryEntry => ({ at_ms: at, v: 6, bot: "tech_lead", asked: { text, about } });
    const said = (at: number, text: string): HistoryEntry => ({ at_ms: at, v: 6, bot: "tech_lead", event: { type: "text", text } });
    const done = (at: number): HistoryEntry => ({ at_ms: at, v: 6, bot: "tech_lead", event: { type: "turn_completed", ok: true, summary: "", duration_ms: null, cost_usd: null } });
    const history = [asked(1, "Why Clerk?", "ADR-0005"), said(2, "Organizations come built in."), done(3), asked(4, "About the other one", "ADR-0002"), said(5, "Not this document."), done(6)];
    render(
      <ApiContext.Provider value={sampleApi()}>
        <DocumentScreen id="ADR-0005" bots={{}} history={history} />
      </ApiContext.Provider>,
    );
    expect(await screen.findByText("Why Clerk?")).toBeInTheDocument();
    expect(screen.getByTestId("bot-kept")).toHaveTextContent("Organizations come built in.");
    expect(screen.queryByText("Not this document.")).toBeNull();
  });

  it("collapses many documents that start to wait into one notice", () => {
    const card = (id: string) => ({ id, title: id, stage: "adr" as const, holder: "tech_lead" as const, implementer: null, status: "proposed", grey_zones: 2, needs_you: true });
    const after = ["ADR-0001", "ADR-0002", "ADR-0003", "ADR-0004"].map(card);
    const notices = cardNotices([], after, [], 1);
    expect(notices).toHaveLength(1);
    expect(notices[0].target).toEqual({ screen: "inbox" });
    expect(cardNotices([], after.slice(0, 2), [], 1)).toHaveLength(2);
  });
});
