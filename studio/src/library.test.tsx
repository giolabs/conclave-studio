// Documents, Sprints and the search palette.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";
import { DocumentsScreen } from "./components/DocumentsScreen";
import { SearchPalette } from "./components/SearchPalette";
import { SprintsScreen } from "./components/SprintsScreen";
import { ApiContext } from "./lib/api";
import { SAMPLE_BOARD } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";

function withApi(ui: React.ReactNode) {
  const api = sampleApi();
  render(<ApiContext.Provider value={api}>{ui}</ApiContext.Provider>);
  return api;
}

describe("Documents", () => {
  it("lists every document with its status and filters by kind", async () => {
    const opened: string[] = [];
    withApi(<DocumentsScreen onOpen={(id) => opened.push(id)} />);
    const adr = (await screen.findByText("ADR-0006")).closest("tr")!;
    expect(within(adr).getByText("proposed")).toBeInTheDocument();
    expect(within(adr).getByText("3 grey zones")).toBeInTheDocument();
    expect(screen.getByText("IDEA-0014")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "ADRs" }));
    expect(screen.queryByText("IDEA-0014")).toBeNull();
    expect(screen.getAllByRole("row")).toHaveLength(4);
    fireEvent.click(adr);
    expect(opened).toEqual(["ADR-0006"]);
  });
});

describe("Sprints", () => {
  it("shows each sprint with the task progress of its specs", async () => {
    const opened: string[] = [];
    withApi(<SprintsScreen cards={SAMPLE_BOARD.cards} onOpen={(id) => opened.push(id)} />);
    const sprint = await screen.findByRole("region", { name: "SPRINT-0001" });
    expect(within(sprint).getByText("2026-12-07 → 2026-12-18")).toBeInTheDocument();
    // SPEC-0001 has four tasks on the sample board, one done; SPEC-0002 has three, none done.
    expect(within(sprint).getByText("1/7 tasks")).toBeInTheDocument();
    expect(within(sprint).getByText("1/4 tasks")).toBeInTheDocument();
    expect(within(sprint).getByRole("progressbar", { name: "SPEC-0002 tasks done" })).toHaveAttribute("aria-valuenow", "0");
    fireEvent.click(within(sprint).getByText("SPEC-0002"));
    expect(opened).toEqual(["SPEC-0002"]);
  });
});

describe("Search", () => {
  it("searches as the PO types and opens the picked document", async () => {
    const opened: string[] = [];
    let closed = 0;
    const api = withApi(<SearchPalette onOpen={(id) => opened.push(id)} onClose={() => (closed += 1)} />);
    const input = screen.getByLabelText("Search documents");
    fireEvent.change(input, { target: { value: "c" } });
    fireEvent.change(input, { target: { value: "clerk" } });
    const results = screen.getByRole("listbox", { name: "Results" });
    await waitFor(() => expect(within(results).getAllByRole("option")).toHaveLength(1));
    expect(api.calls.filter((c) => c.startsWith("search"))).toEqual(["search clerk"]);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(opened).toEqual(["ADR-0005"]);
    expect(closed).toBe(1);
  });

  it("opens with ⌘K from anywhere and closes with Escape", async () => {
    render(<App />);
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Search" });
    fireEvent.keyDown(within(dialog).getByLabelText("Search documents"), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
  });
});
