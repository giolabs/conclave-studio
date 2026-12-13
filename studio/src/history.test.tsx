// The bots' kept conversations in the live feed and Bot detail.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BotScreen } from "./components/BotScreen";
import { Feed } from "./components/flow/Feed";
import { ApiContext } from "./lib/api";
import { keeps } from "./lib/history";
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
