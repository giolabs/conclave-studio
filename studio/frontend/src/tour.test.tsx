import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { anchor } from "./components/GuideScreen";
import { STOPS, placeCard, readProgress } from "./lib/tour";

const coachmark = () => within(screen.getByTestId("tour")).getByRole("dialog");

describe("guided tour", () => {
  it("offers the tour once, and Not now remembers it", () => {
    localStorage.removeItem("conclave-studio-tour");
    const { unmount } = render(<App />);
    expect(screen.getByRole("dialog", { name: "Take the tour of Conclave Studio" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog", { name: "Take the tour of Conclave Studio" })).toBeNull();
    expect(readProgress().offered).toBe(true);
    unmount();
    render(<App />);
    expect(screen.queryByRole("dialog", { name: "Take the tour of Conclave Studio" })).toBeNull();
  });

  it("walks the stops, opening the screen each one needs", () => {
    localStorage.removeItem("conclave-studio-tour");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Start the tour/ }));
    expect(within(coachmark()).getByText("Step 1 of 14")).toBeInTheDocument();
    expect(within(coachmark()).getByRole("heading", { name: "Your repos and screens" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.click(within(coachmark()).getByRole("button", { name: /Next/ }));
    expect(within(coachmark()).getByRole("heading", { name: "Decisions wait for you here" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Decision inbox" })).toBeInTheDocument();
    fireEvent.click(within(coachmark()).getByRole("button", { name: /Back/ }));
    expect(within(coachmark()).getByText("Step 3 of 14")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("tour")).toBeNull();
    expect(readProgress().seen).toEqual(expect.arrayContaining([0, 1, 2, 3]));
  });

  it("ends with the daily loop after the last stop", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Help/ }));
    fireEvent.click(screen.getByRole("button", { name: /Setup and help/ }));
    fireEvent.click(within(coachmark()).getByRole("button", { name: /Next/ }));
    expect(within(coachmark()).getByText(`Step ${STOPS.length} of ${STOPS.length}`)).toBeInTheDocument();
    fireEvent.click(within(coachmark()).getByRole("button", { name: /Finish/ }));
    expect(screen.getByRole("dialog", { name: "You're ready to run your team" })).toBeInTheDocument();
  });

  it("starts from Help at a chapter and ticks the chapters seen", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Help/ }));
    fireEvent.click(screen.getByRole("button", { name: /Decide and review/ }));
    expect(within(coachmark()).getByText("Step 4 of 14")).toBeInTheDocument();
    fireEvent.click(within(coachmark()).getByRole("button", { name: /Next/ }));
    fireEvent.click(within(coachmark()).getByRole("button", { name: "Skip tour" }));
    fireEvent.click(screen.getByRole("button", { name: /Help/ }));
    const chapters = screen.getByRole("list", { name: "Tour chapters" });
    expect(within(chapters).getByRole("button", { name: /Decide and review/ })).toContainElement(within(chapters).getByLabelText("Seen"));
    expect(within(chapters).getAllByLabelText("Seen")).toHaveLength(1);
  });

  it("opens the instruction manual in the app, with its tables", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Help/ }));
    fireEvent.click(screen.getByRole("button", { name: "Instruction manual" }));
    expect(screen.getByRole("heading", { level: 1, name: "Working with Conclave Studio" })).toBeInTheDocument();
    expect(screen.getAllByRole("table").length).toBeGreaterThan(3);
    expect(document.getElementById("keyboard-shortcuts")).not.toBeNull();
  });
});

describe("tour layout", () => {
  beforeEach(() => localStorage.clear());

  it("names headings the way GitHub does, so the guide's own links work", () => {
    expect(anchor("3. The loop: idea → ADR → spec → tasks → code → review")).toBe("3-the-loop-idea--adr--spec--tasks--code--review");
    expect(anchor("Keyboard shortcuts")).toBe("keyboard-shortcuts");
  });

  it("puts the coachmark below, above, beside or inside the ringed element", () => {
    const view = { width: 1400, height: 900 };
    const card = { width: 360, height: 180 };
    expect(placeCard({ x: 1200, y: 10, width: 100, height: 40 }, card, view).side).toBe("bottom");
    expect(placeCard({ x: 300, y: 800, width: 100, height: 60 }, card, view).side).toBe("top");
    expect(placeCard({ x: 0, y: 40, width: 260, height: 840 }, card, view).side).toBe("right");
    expect(placeCard({ x: 1100, y: 40, width: 300, height: 840 }, card, view).side).toBe("left");
    expect(placeCard({ x: 0, y: 0, width: 1400, height: 900 }, card, view).side).toBe("inside");
    expect(placeCard(null, card, view)).toEqual({ x: 520, y: 360, side: "inside" });
  });
});
