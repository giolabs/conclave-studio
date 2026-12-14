import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { skipTourWelcome } from "./test/tour";

describe("resizable panels", () => {
  beforeEach(() => {
    localStorage.clear();
    skipTourWelcome();
  });

  it("widens the sidebar with the keyboard, within its limits, and remembers it", () => {
    const { unmount } = render(<App />);
    const handle = screen.getByRole("separator", { name: "Resize sidebar" });
    expect(handle).toHaveAttribute("aria-valuenow", "240");
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(handle).toHaveAttribute("aria-valuenow", "256");
    for (let i = 0; i < 30; i++) fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(handle).toHaveAttribute("aria-valuenow", "420");
    unmount();
    render(<App />);
    expect(screen.getByRole("separator", { name: "Resize sidebar" })).toHaveAttribute("aria-valuenow", "420");
  });

  it("grows the activity panel when its left edge is dragged left, and resets on double click", () => {
    render(<App />);
    const handle = screen.getByRole("separator", { name: "Resize activity" });
    fireEvent.pointerDown(handle, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 940, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    expect(handle).toHaveAttribute("aria-valuenow", "352");
    expect(screen.getByRole("complementary", { name: "Activity" })).toHaveStyle({ width: "352px" });
    fireEvent.doubleClick(handle);
    expect(handle).toHaveAttribute("aria-valuenow", "292");
  });
});

describe("collapsible panels", () => {
  beforeEach(() => {
    localStorage.clear();
    skipTourWelcome();
  });

  it("folds the sidebar and the activity panel to a rail and brings them back", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(screen.queryByText("Decision inbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide activity" }));
    expect(screen.queryByRole("separator", { name: "Resize activity" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Team board" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show sidebar" }));
    fireEvent.click(screen.getByRole("button", { name: "Show activity" }));
    expect(screen.getByText("Decision inbox")).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize activity" })).toBeInTheDocument();
  });
});
