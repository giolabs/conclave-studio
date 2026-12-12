// First-launch onboarding: four steps, shown until the PO finishes them once.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Onboarding } from "./components/onboarding/Onboarding";
import { SAMPLE_ONBOARDING, SAMPLE_REPO, sampleOnboarding } from "./lib/sampleOnboarding";
import { sampleSetup } from "./lib/setup";
import type { Opened, Project, RuntimeCheck } from "./lib/types";

const setup = () => sampleSetup(SAMPLE_REPO);

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const current = () => screen.getByRole("list", { name: "Setup steps" }).querySelector('[aria-current="step"]');

/** The same setup wizard a repository opened later gets, with its defaults. */
async function setUpWithWizard() {
  click("Set up conclave");
  await screen.findByRole("region", { name: "What I found" });
  await screen.findByText(/^lang = "en"/);
  click("Use defaults");
  click("Set up conclave");
}

async function toProject() {
  click("Get started");
  await screen.findByTestId("runtime-claude");
  click("Continue");
  click("Choose a folder…");
  return screen.findByTestId("repo-card");
}

describe("Onboarding", () => {
  it("walks the four steps and hands over the opened repo without importing old projects", async () => {
    const api = sampleOnboarding();
    const start = vi.spyOn(api, "start");
    const finish = vi.spyOn(api, "finish");
    const done = vi.fn<(opened: Opened, projects: Project[]) => void>();
    render(<Onboarding setup={setup} api={api} state={SAMPLE_ONBOARDING} onDone={done} />);
    expect(current()).toHaveTextContent("Welcome");
    const card = await toProject();
    expect(current()).toHaveTextContent("First project");
    expect(card).toHaveTextContent("No conclave setup");
    expect(screen.getByText("Next: set up conclave in this repository")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Also import 2 projects/ })).not.toBeChecked();
    await setUpWithWizard();
    await screen.findByTestId("bot-pm");
    expect(start).toHaveBeenCalledWith(SAMPLE_REPO);
    expect(screen.getAllByTestId(/^bot-/)).toHaveLength(6);
    click("Open team board");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(finish).toHaveBeenCalledWith(false);
    expect(done.mock.calls[0][0].path).toBe(SAMPLE_REPO.path);
    expect(done.mock.calls[0][1]).toHaveLength(1);
  });

  it("does not go past the runtimes while none is signed in", async () => {
    const api = sampleOnboarding();
    const missing: RuntimeCheck = { runtime: "claude", installed: true, version: "2.1.0", logged_in: false, detail: "not signed in", fix: "claude /login" };
    api.runtimes = async () => [missing];
    render(<Onboarding setup={setup} api={api} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
    click("Get started");
    const claude = await screen.findByTestId("runtime-claude");
    expect(claude).toHaveTextContent("Not signed in");
    expect(within(claude).getByText("claude /login")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("refuses a folder that is not a git repository and skips the init plan for one already set up", async () => {
    const { unmount } = render(<Onboarding setup={setup} api={sampleOnboarding({ ...SAMPLE_REPO, is_git: false, branch: null })} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
    expect(await toProject()).toHaveTextContent("Not a git repository");
    expect(screen.getByRole("button", { name: "Set up conclave" })).toBeDisabled();
    unmount();
    render(<Onboarding setup={setup} api={sampleOnboarding({ ...SAMPLE_REPO, initialized: true })} state={{ ...SAMPLE_ONBOARDING, previous: [] }} onDone={() => undefined} />);
    expect(await toProject()).toHaveTextContent("conclave is set up");
    expect(screen.queryByText("Next: set up conclave in this repository")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("imports the previous projects only when the PO ticks the box, and saves a bot's runtime", async () => {
    const api = sampleOnboarding();
    api.runtimes = async () => (["claude", "codex"] as const).map((runtime) => ({ runtime, installed: true, version: "1.0.0", logged_in: true, detail: "ok", fix: null }));
    const save = vi.spyOn(api, "saveBot");
    const done = vi.fn<(opened: Opened, projects: Project[]) => void>();
    render(<Onboarding setup={setup} api={api} state={SAMPLE_ONBOARDING} onDone={done} />);
    await toProject();
    fireEvent.click(screen.getByRole("checkbox"));
    await setUpWithWizard();
    const qa = await screen.findByTestId("bot-qa");
    fireEvent.click(within(qa).getByRole("button", { name: "Codex" }));
    await waitFor(() => expect(within(qa).getByRole("button", { name: "Codex" })).toHaveAttribute("aria-pressed", "true"));
    expect(save.mock.calls[0][0]).toMatchObject({ role: "qa", runtime: "codex" });
    click("Open team board");
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(done.mock.calls[0][1]).toHaveLength(3);
  });

  it("goes back from the setup wizard to the project step without writing anything", async () => {
    const init = vi.fn();
    render(<Onboarding setup={() => ({ ...sampleSetup(SAMPLE_REPO), init })} api={sampleOnboarding()} state={SAMPLE_ONBOARDING} onDone={() => undefined} />);
    await toProject();
    click("Set up conclave");
    await screen.findByRole("region", { name: "What I found" });
    click("Back");
    expect(await screen.findByTestId("repo-card")).toBeInTheDocument();
    expect(init).not.toHaveBeenCalled();
  });
});
