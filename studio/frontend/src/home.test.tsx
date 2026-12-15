import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import cargo from "../../backend/Cargo.toml?raw";
import App from "./App";
import { Home } from "./components/home/Home";
import { SPLASH_MIN_MS, Splash, useSplash } from "./components/home/Splash";
import { APP_VERSION, LINKS, crateVersion } from "./lib/version";

describe("home", () => {
  it("shows the version Studio was built as", () => {
    expect(APP_VERSION).toBe(crateVersion(cargo));
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    render(<Home onOpen={() => {}} error={null} onLink={() => {}} />);
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText(`Conclave Studio ${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText("gone agentic.")).toBeInTheDocument();
  });

  it("opens a repository from the button and from ⌘O", () => {
    const onOpen = vi.fn();
    render(<Home onOpen={onOpen} error={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Open a repository…/ }));
    fireEvent.keyDown(window, { key: "o", metaKey: true });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("links to this release's notes and the project", () => {
    const opened: string[] = [];
    render(<Home onOpen={() => {}} error={null} onLink={(url) => opened.push(url)} />);
    fireEvent.click(screen.getByRole("button", { name: `What's new in ${APP_VERSION}` }));
    fireEvent.click(screen.getByRole("button", { name: "GitHub" }));
    expect(opened).toEqual([`${LINKS.repo}/releases/tag/v${APP_VERSION}`, LINKS.repo]);
  });

  it("reads the instruction manual with no repository open, and comes back", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Close checkout-api" }));
    fireEvent.click(screen.getByRole("button", { name: "Instruction manual" }));
    expect(screen.getByRole("heading", { name: "Instruction manual" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the tour" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Conclave Studio" })).toBeInTheDocument();
  });
});

describe("launch splash", () => {
  afterEach(() => vi.useRealTimers());

  it("stays at least its minimum, then fades out once Studio is ready", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ ready }) => useSplash(true, ready), { initialProps: { ready: true } });
    expect(result.current).toBe("on");
    act(() => vi.advanceTimersByTime(SPLASH_MIN_MS - 1));
    expect(result.current).toBe("on");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe("leaving");
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toBe("off");
    rerender({ ready: true });
    expect(result.current).toBe("off");
  });

  it("waits for Studio when it takes longer than the minimum", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ ready }) => useSplash(true, ready), { initialProps: { ready: false } });
    act(() => vi.advanceTimersByTime(SPLASH_MIN_MS * 3));
    expect(result.current).toBe("on");
    rerender({ ready: true });
    expect(result.current).toBe("leaving");
  });

  it("is off where Studio starts without one", () => {
    const { result } = renderHook(() => useSplash(false, false));
    expect(result.current).toBe("off");
  });

  it("says what it is opening and the version", () => {
    render(<Splash opening="checkout-api" leaving={false} />);
    expect(screen.getByRole("status", { name: "Starting Conclave Studio" })).toBeInTheDocument();
    expect(screen.getByText("Opening checkout-api…")).toBeInTheDocument();
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
  });
});
