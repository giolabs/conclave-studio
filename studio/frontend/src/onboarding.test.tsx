// First-launch onboarding: the intro, then four steps, shown until the PO finishes them once.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { INTRO_LEAVE_MS, INTRO_MS } from "./components/onboarding/Intro";
import { Onboarding } from "./components/onboarding/Onboarding";
import { sampleDiscovery } from "./lib/discovery";
import { SAMPLE_ONBOARDING, SAMPLE_REPO, sampleOnboarding } from "./lib/sampleOnboarding";
import type { Opened, Project, RuntimeCheck } from "./lib/types";

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const current = () => screen.getByRole("list", { name: "Setup steps" }).querySelector('[aria-current="step"]');
const heading = (name: string) => screen.findByRole("heading", { name });

/** Welcome, runtimes and the three "How it works" pages, up to Get started. */
async function toGetStarted() {
  click("Get started");
  await screen.findByTestId("runtime-claude");
  click("Continue");
  await heading("Meet your AI team");
  click("Next");
  await heading("From idea to merged code");
  click("Next");
  await heading("You make the calls");
  click("Next");
  return heading("Start your first project");
}

describe("Onboarding", () => {
  it("can continue locally when Studio identity providers are unavailable", async () => {
    const account = {
      status: async () => ({ providers: [], identity: null }),
      start: vi.fn(),
      open: vi.fn(),
      poll: vi.fn(),
      cancel: vi.fn().mockResolvedValue(undefined),
    };
    render(<Onboarding api={sampleOnboarding()} account={account} state={SAMPLE_ONBOARDING} onDone={vi.fn()} />);
    click("Get started");
    await screen.findByText(/sign-in is unavailable in this installation/i);
    expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    click("Continue locally");
    await screen.findByTestId("runtime-claude");
    expect(account.start).not.toHaveBeenCalled();
  });

  it("shows what Studio does, then opens the chosen repository without setting it up", async () => {
    const api = sampleOnboarding();
    const open = vi.spyOn(api, "open");
    const finish = vi.spyOn(api, "finish");
    const done = vi.fn<(opened: Opened | null, projects: Project[], next?: string) => void>();
    render(<Onboarding api={api} state={SAMPLE_ONBOARDING} onDone={done} />);
    expect(current()).toHaveTextContent("Welcome");
    click("Get started");
    await screen.findByTestId("runtime-claude");
    click("Continue");
    await heading("Meet your AI team");
    expect(current()).toHaveTextContent("How it works");
    expect(screen.getAllByTestId(/^bot-/)).toHaveLength(6);
    click("Next");
    expect(screen.getByRole("list", { name: "From idea to code" }).children).toHaveLength(5);
    click("Next");
    click("Next");
    await heading("Start your first project");
    expect(screen.getByRole("checkbox", { name: /Also import 2 projects/ })).not.toBeChecked();
    click("Choose folder…");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(open).toHaveBeenCalledWith(SAMPLE_REPO.path);
    expect(finish).toHaveBeenCalledWith(false);
    expect(done.mock.calls[0][0]?.path).toBe(SAMPLE_REPO.path);
    expect(done.mock.calls[0][1]).toHaveLength(1);
    expect(done.mock.calls[0][2]).toBe("map");
  });

  it("creates a new project and sends it to the discovery", async () => {
    const api = sampleOnboarding();
    const discovery = sampleDiscovery();
    const create = vi.spyOn(discovery, "createProject");
    const done = vi.fn<(opened: Opened | null, projects: Project[], next?: string) => void>();
    render(<Onboarding api={api} discovery={discovery} state={SAMPLE_ONBOARDING} onDone={done} />);
    await toGetStarted();
    fireEvent.click(screen.getByRole("radio", { name: "Start a new project from an idea" }));
    fireEvent.change(await screen.findByLabelText("Project name"), { target: { value: "vetbook" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Create and start discovery/ })).toBeEnabled());
    click(/Create and start discovery/);
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(create).toHaveBeenCalledWith(expect.any(String), "vetbook", true);
    expect(done.mock.calls[0][2]).toBe("discovery");
  });

  it("does not go past the runtimes while none is signed in", async () => {
    const api = sampleOnboarding();
    const missing: RuntimeCheck = { runtime: "claude", installed: true, version: "2.1.0", logged_in: false, detail: "not signed in", fix: "claude /login" };
    api.runtimes = async () => [missing];
    render(<Onboarding api={api} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
    click("Get started");
    const claude = await screen.findByTestId("runtime-claude");
    expect(claude).toHaveTextContent("Not signed in");
    expect(within(claude).getByText("claude /login")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("walks back through the feature pages", async () => {
    render(<Onboarding api={sampleOnboarding()} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
    await toGetStarted();
    click("Back");
    await heading("You make the calls");
    click("Back");
    await heading("From idea to merged code");
  });

  it("refuses a folder that is not a git repository", async () => {
    const api = sampleOnboarding({ ...SAMPLE_REPO, is_git: false, branch: null });
    const open = vi.spyOn(api, "open");
    const done = vi.fn();
    render(<Onboarding api={api} state={SAMPLE_ONBOARDING} onDone={done} />);
    await toGetStarted();
    click("Choose folder…");
    expect(await screen.findByRole("alert")).toHaveTextContent("checkout-api is not a git repository");
    expect(open).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });

  it("skips to Home with the previous projects the PO chose to import", async () => {
    const api = sampleOnboarding();
    const done = vi.fn<(opened: Opened | null, projects: Project[]) => void>();
    render(<Onboarding api={api} state={SAMPLE_ONBOARDING} onDone={done} />);
    await toGetStarted();
    fireEvent.click(screen.getByRole("checkbox", { name: /Also import/ }));
    click("Skip, go to Home");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(done.mock.calls[0][0]).toBeNull();
    expect(done.mock.calls[0][1]).toHaveLength(2);
  });

  it("plays the intro over Welcome, and Esc fades it out early", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<Onboarding intro api={sampleOnboarding()} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
      const intro = () => screen.queryByRole("status", { name: "Welcome to Conclave Studio" });
      expect(intro()).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(INTRO_LEAVE_MS));
      expect(intro()).toHaveClass("intro-leave");
      act(() => vi.advanceTimersByTime(INTRO_MS - INTRO_LEAVE_MS));
      expect(intro()).not.toBeInTheDocument();
      expect(current()).toHaveTextContent("Welcome");
      unmount();
      render(<Onboarding intro api={sampleOnboarding()} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
      fireEvent.keyDown(window, { key: "Escape" });
      act(() => vi.advanceTimersByTime(INTRO_MS - INTRO_LEAVE_MS));
      expect(screen.queryByRole("status", { name: "Welcome to Conclave Studio" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
