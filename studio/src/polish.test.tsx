// What the screens took from conclave-studio.pen beyond layout: handoff states, the handoff
// inspector, decided items, the page outline and the tools table.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
    expect(screen.getByText("2 decisions pending")).toBeInTheDocument();
  });

  it("shows the picked handoff in the inspector and sends the PO to the inbox", () => {
    const went: string[] = [];
    render(<FlowScreen activity={ACTIVITY} bots={{}} now={SAMPLE_NOW} repo="acme" onInbox={() => went.push("inbox")} onOpen={(id) => went.push(id)} />);
    const inspector = screen.getByRole("complementary", { name: "Selected handoff" });
    expect(within(inspector).getByText("Auth with Clerk")).toBeInTheDocument();
    fireEvent.click(within(inspector).getByRole("button", { name: "Decide in inbox" }));
    fireEvent.click(screen.getByText(/ADR status badges/));
    expect(within(inspector).getByText("ADR status badges")).toBeInTheDocument();
    // A task has no document, and it does not wait for the PO.
    expect(within(inspector).queryByRole("button")).toBeNull();
    expect(went).toEqual(["inbox"]);
  });

  it("filters the log to the last 24 hours", () => {
    const old: Activity = { handoff: { ...ACTIVITY[0].handoff, artifact: "IDEA-0001", at_ms: SAMPLE_NOW - 3 * 86_400_000 }, title: "Old idea" };
    render(<FlowScreen activity={[...ACTIVITY, old]} bots={{}} now={SAMPLE_NOW} repo="acme" />);
    expect(screen.getByText(/Old idea/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Last 24h" }));
    expect(screen.queryByText(/Old idea/)).toBeNull();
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
