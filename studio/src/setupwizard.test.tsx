import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SetupWizard } from "./components/setup/SetupWizard";
import { SAMPLE_REPO } from "./lib/sampleOnboarding";
import { type SetupApi, sampleSetup } from "./lib/setup";
import type { InitOptions } from "./lib/types";

function wizard(api: SetupApi = sampleSetup(SAMPLE_REPO)) {
  const init = vi.spyOn(api, "init");
  const onDone = vi.fn();
  render(<SetupWizard api={api} repo="checkout-api" onDone={onDone} />);
  return { init, onDone };
}

const next = (name: string | RegExp = "Continue") => fireEvent.click(screen.getByRole("button", { name }));
const toml = () => screen.getByLabelText(".conclave/config.toml");

describe("the setup wizard", () => {
  it("shows what it found and sets up with the defaults in two clicks", async () => {
    const { init, onDone } = wizard();
    const found = within(await screen.findByRole("region", { name: "What I found" }));
    expect(found.getByText("TypeScript, Node")).toBeInTheDocument();
    expect(found.getByText("CLAUDE.md")).toBeInTheDocument();
    await screen.findByText(/^lang = "en"/);
    next("Use defaults");
    expect(screen.getByRole("heading", { name: "Review and set up" })).toBeInTheDocument();
    next("Set up conclave");
    expect(await screen.findByRole("heading", { name: "checkout-api is ready" })).toBeInTheDocument();
    expect(init.mock.calls[0][0]).toMatchObject({ framework: "none", lang: "en", adr_dir: "docs/adr" });
    expect(screen.getByText("Created 3 folders and kept 1")).toBeInTheDocument();
    next("Open the board");
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ initialized: true }));
  });

  it("installs the framework the repo lacks before going on", async () => {
    wizard(sampleSetup(SAMPLE_REPO, ["Downloading openspec…", "✔ openspec/ created"]));
    await screen.findByText(/^lang = "en"/);
    next("Start");
    fireEvent.click(screen.getByRole("radio", { name: /OpenSpec/ }));
    expect(await screen.findByText(/scripts\/binary\/install.sh \| sh/)).toBeInTheDocument();
    await waitFor(() => expect(toml().querySelector("[data-lit]")).toHaveTextContent('framework = "openspec"'));
    next("Install OpenSpec and continue");
    expect(await screen.findByRole("heading", { name: "Language and team" })).toBeInTheDocument();
    next("Back");
    expect(screen.getByRole("radio", { name: /OpenSpec/ }).closest("div")).toHaveTextContent("Detected");
  });

  it("says what a framework needs instead of installing it", async () => {
    wizard();
    await screen.findByText(/^lang = "en"/);
    next("Start");
    fireEvent.click(screen.getByRole("radio", { name: /GitHub Spec Kit/ }));
    expect(await screen.findByText(/uv is not on this Mac/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install GitHub Spec Kit and continue" })).toBeDisabled();
  });

  it("keeps folders inside the repository", async () => {
    wizard();
    await screen.findByText(/^lang = "en"/);
    next("Start");
    next();
    next();
    fireEvent.change(screen.getByLabelText("ADRs folder"), { target: { value: "../elsewhere" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("inside the repository");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Reset to defaults/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("writes the answers the PO changed", async () => {
    const { init } = wizard();
    await screen.findByText(/^lang = "en"/);
    next("Start");
    next();
    fireEvent.click(screen.getByRole("radio", { name: "Español" }));
    fireEvent.click(screen.getByRole("radio", { name: /A team/ }));
    next();
    fireEvent.change(screen.getByLabelText("ADRs prefix"), { target: { value: "dec" } });
    next();
    fireEvent.click(screen.getByRole("checkbox", { name: /Jira \/ Linear/ }));
    expect(screen.getByText("4 of 5 sources allowed")).toBeInTheDocument();
    next();
    next("Set up conclave");
    await screen.findByRole("heading", { name: "checkout-api is ready" });
    const sent: InitOptions = init.mock.calls[0][0];
    expect(sent).toMatchObject({ lang: "es", team_mode: "team", adr_prefix: "DEC" });
    expect(sent.sources).toEqual(["docs", "web", "repo", "github"]);
  });

  it("lights every line of a multi-line array and shows each line once", async () => {
    wizard();
    await screen.findByText(/^lang = "en"/);
    next("Start");
    next();
    next();
    next();
    await waitFor(() => expect(toml().querySelectorAll("[data-lit]")).toHaveLength(7));
    expect([...toml().querySelectorAll("[data-lit]")].map((l) => l.textContent?.trim())).toEqual(["sources = [", '"docs",', '"web",', '"repo",', '"github",', '"tracker",', "]"]);
    expect([...toml().children].filter((l) => l.textContent === "]")).toHaveLength(2);
  });
});
