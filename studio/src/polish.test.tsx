// What the screens took from conclave-studio.pen beyond layout: handoff states, the handoff
// inspector, decided items, the page outline and the tools table.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Summary } from "./components/BoardView";
import { BotScreen } from "./components/BotScreen";
import { DocumentScreen } from "./components/DocumentScreen";
import { FlowScreen } from "./components/FlowScreen";
import { InboxScreen } from "./components/InboxScreen";
import { ApiContext } from "./lib/api";
import type { BotLive } from "./lib/bots";
import { handoffState } from "./lib/flow";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";
import type { Activity } from "./lib/types";

const ACTIVITY = SAMPLE_BOARD.activity;
const blocked: BotLive = { status: "blocked", action: "claude is not signed in", streaming: "", lastText: null, approval: null };

function withApi(ui: React.ReactNode) {
  render(<ApiContext.Provider value={sampleApi()}>{ui}</ApiContext.Provider>);
}

describe("handoff states", () => {
  const at = (artifact: string) => ACTIVITY.find((a) => a.handoff.artifact === artifact)!;

  it("reads a handoff's state from where its artifact is now", () => {
    expect(handoffState(at("ADR-0005"), ACTIVITY, {})).toBe("needs_po");
    expect(handoffState(at("SPEC-0001 · T2"), ACTIVITY, {})).toBe("active");
    expect(handoffState(at("SPEC-0001 · T2"), ACTIVITY, { qa: blocked })).toBe("blocked");
    const done: Activity = { handoff: { ...at("ADR-0004").handoff, from: "po", to: "po", stage: "done" }, title: "Markdown as source of truth" };
    expect(handoffState(done, [done, ...ACTIVITY], {})).toBe("accepted");
    expect(handoffState(at("ADR-0004"), [done, ...ACTIVITY], {})).toBe("queued");
  });

  it("colors the edges and tells the PO how many decisions wait", () => {
    render(<FlowScreen activity={ACTIVITY} bots={{}} now={SAMPLE_NOW} repo="acme" pending={2} />);
    expect(screen.getByTestId("edge-tech_lead-po")).toHaveAttribute("data-tone", "needs_po");
    expect(screen.getByTestId("edge-backend-qa")).toHaveAttribute("data-tone", "active");
    expect(screen.getByTestId("edge-pm-tech_lead")).toHaveAttribute("data-tone", "queued");
    expect(within(screen.getByTestId("node-po")).getByText("2 for you")).toBeInTheDocument();
    expect(within(screen.getByTestId("node-backend")).getByText("last: SPEC-0001 · T2")).toBeInTheDocument();
  });

  it("filters the live feed and opens a document or the inbox from it", () => {
    const went: string[] = [];
    const asks: BotLive = { status: "waiting_for_po", action: "asks you a question", streaming: "", lastText: null, approval: null, question: { requestId: "q1", questions: [] } };
    render(
      <ApiContext.Provider value={sampleApi()}>
        <FlowScreen activity={ACTIVITY} bots={{ pm: asks }} now={SAMPLE_NOW} repo="acme" onInbox={() => went.push("inbox")} onOpen={(id) => went.push(id)} />
      </ApiContext.Provider>,
    );
    const feed = screen.getByRole("region", { name: "Live feed" });
    expect(within(feed).getAllByTestId("feed-handoff")).toHaveLength(5);
    fireEvent.click(within(feed).getByRole("tab", { name: "Between bots" }));
    expect(within(feed).getAllByTestId("feed-handoff")).toHaveLength(1);
    expect(within(feed).queryByTestId("live-pm")).toBeNull();
    fireEvent.click(within(feed).getByRole("tab", { name: /For you · 3/ }));
    expect(within(feed).getAllByTestId("feed-handoff")).toHaveLength(2);
    fireEvent.click(within(within(feed).getByTestId("live-pm")).getByRole("button", { name: "Answer in the inbox" }));
    fireEvent.click(within(feed).getByRole("button", { name: "ADR-0005 · Auth with Clerk" }));
    expect(went).toEqual(["inbox", "ADR-0005"]);
  });

  it("draws who handed what to whom on the interaction timeline", () => {
    const old: Activity = { handoff: { ...ACTIVITY[0].handoff, artifact: "IDEA-0001", at_ms: SAMPLE_NOW - 3 * 86_400_000 }, title: "Old idea" };
    render(<FlowScreen activity={[...ACTIVITY, old]} bots={{ qa: { status: "working", action: "reviewing", streaming: "", lastText: null, approval: null } }} now={SAMPLE_NOW} repo="acme" />);
    const timeline = screen.getByRole("region", { name: "Interaction" });
    expect(within(timeline).getByRole("tab", { name: "15m" })).toHaveAttribute("aria-selected", "true");
    expect(within(timeline).getByTestId("link-backend-qa")).toHaveTextContent("SPEC-0001 · T2");
    expect(within(timeline).queryByText("IDEA-0001")).toBeNull();
    expect(within(timeline).getByTestId("span-qa")).toHaveAttribute("data-live", "true");
    fireEvent.click(within(timeline).getByRole("tab", { name: "Sprint" }));
    expect(within(timeline).getByText("IDEA-0001")).toBeInTheDocument();
  });

  it("puts the views in tabs and announces handoffs between bots when there is little room", () => {
    const Observer = class {
      constructor(private cb: (e: { contentRect: { width: number } }[]) => void) {}
      observe() {
        this.cb([{ contentRect: { width: 780 } }]);
      }
      disconnect() {}
    };
    vi.stubGlobal("ResizeObserver", Observer);
    const { rerender } = render(<FlowScreen activity={ACTIVITY} bots={{}} now={SAMPLE_NOW} repo="acme" />);
    const sent: Activity = { handoff: { from: "qa", to: "backend", artifact: "SPEC-0001 · T2", stage: "code", note: "Missing a test for an expired token.", at_ms: SAMPLE_NOW + 1000 }, title: "ADR status badges" };
    rerender(<FlowScreen activity={[sent, ...ACTIVITY]} bots={{}} now={SAMPLE_NOW} repo="acme" />);
    vi.unstubAllGlobals();
    expect(screen.getByRole("tab", { name: "Map" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("region", { name: "Live feed" })).toBeNull();
    expect(screen.getByTestId("flow-toast")).toHaveTextContent("Missing a test for an expired token.");
    fireEvent.click(screen.getByRole("button", { name: "Open feed" }));
    expect(screen.getByRole("region", { name: "Live feed" })).toBeInTheDocument();
  });
});

describe("board summary", () => {
  it("counts blocked bots next to what needs the PO", () => {
    render(<Summary cards={SAMPLE_BOARD.cards} bots={{ backend: blocked }} />);
    expect(screen.getByText("1 blocked")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Done" })).toHaveAttribute("aria-valuenow", "14");
  });
});

describe("decision inbox: decided", () => {
  it("lists what the PO accepted or sent back, from the handoff log", async () => {
    const opened: string[] = [];
    const accepted: Activity = { handoff: { from: "po", to: "po", artifact: "ADR-0004", stage: "done", note: null, at_ms: SAMPLE_NOW - 60_000 }, title: "Markdown as source of truth" };
    const sentBack: Activity = { handoff: { from: "po", to: "pm", artifact: "SPEC-0002", stage: "spec", note: "Split it", at_ms: SAMPLE_NOW - 120_000 }, title: "Sprint file format" };
    withApi(<InboxScreen now={SAMPLE_NOW} onOpen={(id) => opened.push(id)} activity={[accepted, sentBack, ...ACTIVITY]} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Decided" }));
    const list = screen.getByRole("region", { name: "Decided" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("Accepted")).toBeInTheDocument();
    expect(within(list).getByText("Changes requested")).toBeInTheDocument();
    fireEvent.click(within(list).getByText("Sprint file format"));
    expect(opened).toEqual(["SPEC-0002"]);
  });
});

describe("document detail: outline", () => {
  it("lists the document's sections", async () => {
    withApi(<DocumentScreen id="ADR-0005" />);
    const outline = await screen.findByRole("navigation", { name: "On this page" });
    expect(within(outline).getAllByRole("button").map((b) => b.textContent)).toEqual(["Context", "Decision", "Rules", "Verify"]);
    fireEvent.click(screen.getByRole("tab", { name: "Source" }));
    expect(screen.queryByRole("navigation", { name: "On this page" })).toBeNull();
  });
});

describe("bot detail: tools", () => {
  it("says what the bot may do alone, what it asks for and what only the PO does", async () => {
    withApi(<BotScreen role="tech_lead" live={undefined} cards={SAMPLE_BOARD.cards} activity={ACTIVITY} now={SAMPLE_NOW} />);
    const tools = await screen.findByRole("region", { name: "Tools" });
    const rows = within(tools).getAllByRole("listitem");
    expect(rows[rows.length - 1]).toHaveTextContent("conclave accept");
    expect(rows[rows.length - 1]).toHaveTextContent("PO only");
    expect(within(tools).getByText("Asks you")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "History" })).getAllByRole("listitem")).toHaveLength(3);
  });
});
