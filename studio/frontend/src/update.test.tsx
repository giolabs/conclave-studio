import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpdateLayer } from "./components/update/UpdateLayer";
import { SAMPLE_UPDATE, sampleUpdate } from "./lib/sampleUpdate";
import { CHECK_REQUEST, noteLines, requestUpdateCheck, snooze, snoozed } from "./lib/update";
import { HelpMenu } from "./components/tour/HelpMenu";
import type { Role } from "./lib/types";

const NOW = 1_797_100_000_000;

function layer(api: ReturnType<typeof sampleUpdate>, running: Role[] = [], interrupted: Role[] = []) {
  const onOpenBot = vi.fn();
  render(<UpdateLayer api={api} running={running} interrupted={interrupted} onOpenBot={onOpenBot} onNotes={() => {}} now={() => NOW} />);
  return onOpenBot;
}

async function openSheet() {
  fireEvent.click(await screen.findByText("See what's new"));
}

describe("in-app updates", () => {
  afterEach(() => localStorage.clear());

  it("offers a release and lists its notes up to the install steps", async () => {
    layer(sampleUpdate({ available: true }));
    expect(await screen.findByText("Conclave Studio 0.1.5 is ready")).toBeInTheDocument();
    await openSheet();
    expect(screen.getByText("Next step suggestions on the Team board and the live flow.")).toBeInTheDocument();
    expect(screen.queryByText("Download the dmg.")).not.toBeInTheDocument();
    expect(screen.getByText("Nothing is lost")).toBeInTheDocument();
  });

  it("waits for working bots by default, and can stop waiting", async () => {
    const api = sampleUpdate({ available: true });
    layer(api, ["backend", "qa"]);
    await openSheet();
    expect(screen.getByText("2 bots are working")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Update when they finish" }));
    expect(await screen.findByText("Waiting for the bots to finish")).toBeInTheDocument();
    expect(api.calls).toEqual(["whenIdle:true"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(api.calls).toEqual(["whenIdle:true", "whenIdle:false"]));
  });

  it("stops the bots only when the PO picks it", async () => {
    const api = sampleUpdate({ available: true });
    layer(api, ["backend"]);
    await openSheet();
    fireEvent.click(screen.getByRole("radio", { name: /Stop them and update now/ }));
    fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    await waitFor(() => expect(api.calls).toEqual(["install:true"]));
  });

  it("installs at once when no bot is working", async () => {
    const api = sampleUpdate({ available: true });
    layer(api);
    await openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    await waitFor(() => expect(api.calls).toEqual(["install:false"]));
  });

  it("Later hides the release until the next day", async () => {
    layer(sampleUpdate({ available: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    expect(screen.queryByText("Conclave Studio 0.1.5 is ready")).not.toBeInTheDocument();
    expect(snoozed(SAMPLE_UPDATE.version, NOW + 1000)).toBe(true);
    expect(snoozed(SAMPLE_UPDATE.version, NOW + 25 * 3600 * 1000)).toBe(false);
    expect(snoozed("0.1.6", NOW)).toBe(false);
  });

  it("after the restart, shows the read-back and continues a cut-off bot", async () => {
    const onOpenBot = layer(sampleUpdate({ updatedFrom: "0.1.4" }), [], ["backend"]);
    expect(await screen.findByText(/Studio read this repository back/)).toBeInTheDocument();
    expect(screen.getByText("Bot sessions · 12 kept events")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue 1 bot" }));
    expect(onOpenBot).toHaveBeenCalledWith("backend");
  });

  it("says not to start a bot when the new version can't read the repository", async () => {
    layer(sampleUpdate({ updatedFrom: "0.1.4", readBack: [{ name: "Team", ok: false, detail: "backend.md: unknown runtime" }] }), [], ["backend"]);
    expect(await screen.findByText(/Don't start a bot yet/)).toBeInTheDocument();
    expect(screen.getByText(/backups\/20261212T182640Z-from-0.1.4/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue 1 bot" })).not.toBeInTheDocument();
  });

  it("shows nothing on a normal launch", async () => {
    layer(sampleUpdate());
    await act(async () => {});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("reads note bullets without markdown", () => {
    expect(noteLines("## New\n- **Bold** and `code`\n  - nested\n## Install\n- skip")).toEqual(["Bold and code", "nested"]);
  });

  describe("check for updates", () => {
    it("says so when this is the newest version", async () => {
      const api = sampleUpdate();
      layer(api);
      act(() => requestUpdateCheck());
      expect(await screen.findByText("You have the latest version")).toBeInTheDocument();
      expect(screen.getByText("Conclave Studio 0.1.4 is the newest release. Checked just now.")).toBeInTheDocument();
      expect(api.calls).toEqual(["check"]);
    });

    it("offers a newer release even after Later", async () => {
      snooze("0.1.5", NOW);
      layer(sampleUpdate({ available: true }));
      await waitFor(() => expect(screen.queryByText("Conclave Studio 0.1.5 is ready")).not.toBeInTheDocument());
      act(() => requestUpdateCheck());
      expect(await screen.findByText("Conclave Studio 0.1.5 is ready")).toBeInTheDocument();
    });

    it("can try again when GitHub does not answer", async () => {
      const api = sampleUpdate({ checkError: "network unreachable" });
      layer(api);
      act(() => requestUpdateCheck());
      expect(await screen.findByText("Couldn't check for updates")).toBeInTheDocument();
      expect(screen.getByText("Error: network unreachable")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(api.calls).toEqual(["check", "check"]));
    });

    it("does not check in a build without an update key", async () => {
      const api = sampleUpdate({ enabled: false });
      layer(api);
      act(() => requestUpdateCheck());
      expect(await screen.findByText("Updates are off in this build")).toBeInTheDocument();
      expect(api.calls).toEqual([]);
    });

    it("is in the Help menu with the installed version", async () => {
      const asked = vi.fn();
      window.addEventListener(CHECK_REQUEST, asked);
      render(<HelpMenu onLogs={() => {}} />);
      fireEvent.click(screen.getByText("Help"));
      fireEvent.click(await screen.findByText("Check for updates…"));
      expect(asked).toHaveBeenCalledTimes(1);
      window.removeEventListener(CHECK_REQUEST, asked);
    });
  });
});
