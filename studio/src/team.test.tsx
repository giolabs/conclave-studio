// Team settings, and signing in to a runtime from the setup screen.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SetupScreen } from "./components/SetupScreen";
import { Sidebar } from "./components/Sidebar";
import { TeamScreen } from "./components/TeamScreen";
import { ApiContext } from "./lib/api";
import { sampleApi } from "./lib/sampleApi";

describe("Team settings", () => {
  it("lists the six bots with their runtime and says which runtime is ready", async () => {
    render(
      <ApiContext.Provider value={sampleApi()}>
        <TeamScreen />
      </ApiContext.Provider>,
    );
    const bots = await screen.findByRole("list", { name: "Bots" });
    await waitFor(() => expect(within(bots).getAllByRole("listitem")).toHaveLength(6));
    await waitFor(() => expect(screen.getByTestId("team-runtime-claude")).toHaveTextContent("6 bots"));
    expect(screen.getByTestId("team-runtime-claude")).toHaveTextContent("Ready");
    expect(screen.getByTestId("team-runtime-codex")).toHaveTextContent("Not signed in");
  });

  it("saves a bot's runtime and model, and warns when that runtime is not signed in", async () => {
    const api = sampleApi();
    const opened: string[] = [];
    render(
      <ApiContext.Provider value={api}>
        <TeamScreen onOpenBot={(r) => opened.push(r)} />
      </ApiContext.Provider>,
    );
    const row = await screen.findByRole("listitem", { name: "QA bot" });
    const save = within(row).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.click(within(row).getByRole("tab", { name: "Codex" }));
    fireEvent.change(within(row).getByLabelText("Model of QA bot"), { target: { value: "gpt-5.2-codex" } });
    fireEvent.click(save);
    await waitFor(() => expect(api.calls).toContain("save qa codex"));
    await waitFor(() => expect(screen.getByTestId("team-runtime-codex")).toHaveTextContent("1 bot"));
    expect(within(row).getByText("Codex is not signed in")).toBeInTheDocument();
    expect(within(row).getByText(".conclave/team/qa.md")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: /Instructions/ }));
    expect(opened).toEqual(["qa"]);
  });
});

describe("Sign in from the setup screen", () => {
  it("opens Terminal on the runtime's own login and checks again when the window gets focus", async () => {
    const api = sampleApi();
    render(
      <ApiContext.Provider value={api}>
        <SetupScreen onContinue={() => {}} />
      </ApiContext.Provider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Sign in to Codex" }));
    await waitFor(() => expect(api.calls).toContain("fix codex"));
    expect(await screen.findByText(/Terminal is open/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sign in to Claude Code/ })).toBeNull();
    const before = api.calls.filter((c) => c === "setup").length;
    fireEvent.focus(window);
    await waitFor(() => expect(api.calls.filter((c) => c === "setup").length).toBe(before + 1));
    expect(screen.getByText(/Terminal is open/)).toBeInTheDocument();
  });

  it("is reachable from the sidebar", () => {
    let opened = 0;
    render(<Sidebar repo="acme" path="/repo" inbox={0} bots={{}} screen="team" onNavigate={() => {}} onSetup={() => (opened += 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Runtimes and sign-in" }));
    expect(opened).toBe(1);
    expect(screen.getByRole("button", { name: "Team settings" })).toHaveAttribute("aria-current", "page");
  });
});
