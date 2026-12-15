// Requirements: what Studio needs, and installing or repairing it only after a click.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RequirementsScreen, fixAllQueue } from "./components/requirements/RequirementsScreen";
import { diffLines, diffSummary } from "./lib/diff";
import { sampleRequirements } from "./lib/requirements";
import type { Requirement } from "./lib/types";

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const row = (id: string) => screen.findByTestId(`req-${id}`);

function show(api = sampleRequirements()) {
  const onSetup = vi.fn();
  render(<RequirementsScreen api={api} repo="checkout-api" onSetup={onSetup} />);
  return { api, onSetup };
}

describe("Requirements screen", () => {
  it("opens Studio's log from the header", async () => {
    const api = sampleRequirements();
    const openLogs = vi.spyOn(api, "openLogs");
    show(api);
    await row("claude");
    click("Open logs");
    expect(openLogs).toHaveBeenCalledOnce();
  });

  it("lists this Mac and this project with one status and one action per row", async () => {
    show();
    expect(await row("codex")).toHaveTextContent("Outdated");
    expect(within(await row("codex")).getByRole("button", { name: "Update" })).toBeInTheDocument();
    expect(within(await row("claude")).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/4 items need attention/)).toBeInTheDocument();
    const mac = screen.getByRole("region", { name: "This Mac" });
    expect(within(mac).getAllByRole("listitem")).toHaveLength(5);
    expect(within(screen.getByRole("region", { name: "This project" })).getByTestId("req-team")).toHaveTextContent("4 of 6 bots");
    // Optional rows are listed but do not count.
    expect(await row("conclave")).toHaveAttribute("data-status", "optional");
  });

  it("shows the exact command first and runs it only on the click", async () => {
    const api = sampleRequirements(["==> Pouring gh", "Done."]);
    const run = vi.spyOn(api, "run");
    show(api);
    fireEvent.click(within(await row("gh")).getByRole("button", { name: "Install…" }));
    const sheet = await screen.findByRole("dialog", { name: "Install GitHub CLI" });
    expect(within(sheet).getByTestId("command")).toHaveTextContent("brew install gh");
    expect(sheet).toHaveTextContent("Source: formulae.brew.sh/formula/gh");
    expect(sheet).toHaveTextContent("never uses sudo");
    fireEvent.click(within(sheet).getByRole("radio", { name: /Official installer/ }));
    expect(within(sheet).getByTestId("command")).toHaveTextContent("open https://github.com/cli/cli/releases/latest");
    expect(screen.getByRole("button", { name: "Open download page" })).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("radio", { name: /Homebrew/ }));
    expect(run).not.toHaveBeenCalled();

    click("Run install");
    expect(run).toHaveBeenCalledWith("gh", "brew", expect.any(Function));
    expect(await screen.findByText("GitHub CLI (gh) is ready.")).toBeInTheDocument();
    expect(screen.getByLabelText("Live output")).toHaveTextContent("$ brew install gh==> Pouring ghDone.");
    expect(screen.getByRole("dialog")).toHaveTextContent("Saved to ~/Library/Logs/Conclave Studio/install.log.");
    click("Done");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await row("gh")).toHaveAttribute("data-status", "ready");
    expect(screen.getByText(/3 items need attention/)).toBeInTheDocument();
  });

  it("offers only the command when the PO wants to run it themselves", async () => {
    show();
    fireEvent.click(within(await row("codex")).getByRole("button", { name: "Update" }));
    const sheet = await screen.findByRole("dialog", { name: "Update Codex" });
    expect(within(sheet).getByTestId("command")).toHaveTextContent("brew upgrade --cask codex");
    fireEvent.click(within(sheet).getByRole("radio", { name: /I'll do it myself/ }));
    expect(screen.queryByRole("button", { name: "Run update" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open in Terminal/ })).not.toBeInTheDocument();
    click("Close");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("links the conclave command only after showing the exact line", async () => {
    const api = sampleRequirements();
    const run = vi.spyOn(api, "run");
    show(api);
    fireEvent.click(within(await row("conclave")).getByRole("button", { name: "Add to PATH" }));
    const sheet = await screen.findByRole("dialog", { name: "Add conclave to your PATH" });
    expect(within(sheet).getByTestId("command")).toHaveTextContent("ln -sfn '/Applications/Conclave Studio.app/Contents/MacOS/conclave-studio' \"$HOME/.local/bin/conclave\"");
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add to PATH" }));
    expect(run).toHaveBeenCalledWith("conclave", "link", expect.any(Function));
    click(await screen.findByRole("button", { name: "Done" }).then(() => "Done"));
    expect(await row("conclave")).toHaveAttribute("data-status", "ready");
  });

  it("reports a failed run with its output and lets the PO retry or stop", async () => {
    const api = sampleRequirements();
    let finish: (ok: boolean) => void = () => undefined;
    api.run = (_tool, _method, onLine) => {
      onLine("Error: Permission denied");
      return new Promise<boolean>((resolve) => (finish = resolve));
    };
    const stop = vi.spyOn(api, "stop");
    show(api);
    fireEvent.click(within(await row("gh")).getByRole("button", { name: "Install…" }));
    await screen.findByRole("dialog");
    click("Run install");
    expect(await screen.findByText("Error: Permission denied")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Installing…" })).toBeDisabled();
    click("Stop");
    expect(stop).toHaveBeenCalled();
    finish(false);
    expect(await screen.findByText(/^Stopped\./)).toBeInTheDocument();
    click("Try again");
    await waitFor(() => expect(screen.getByRole("button", { name: "Installing…" })).toBeDisabled());
    finish(false);
    expect(await screen.findByText(/The command failed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in Terminal" })).toBeInTheDocument();
    expect(await row("gh")).toHaveAttribute("data-status", "missing");
  });

  it("shows each file before writing it and applies only what is ticked", async () => {
    const api = sampleRequirements();
    const apply = vi.spyOn(api, "apply");
    show(api);
    fireEvent.click(within(await row("team")).getByRole("button", { name: "Review…" }));
    const sheet = await screen.findByRole("dialog", { name: "Finish setting up checkout-api" });
    expect(sheet).toHaveTextContent("Nothing is committed or pushed.");
    const diff = await within(sheet).findByTestId("diff");
    expect(diff).toHaveTextContent(".conclave/team/designer.md");
    expect(diff).toHaveTextContent("new · +8");
    expect(within(diff).getAllByRole("listitem")[1]).toHaveTextContent("+ role: designer");
    fireEvent.click(within(sheet).getByRole("button", { name: ".conclave/team/qa.md" }));
    expect(within(sheet).getByTestId("diff")).toHaveTextContent("+ role: qa");

    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Add 2 bot definitions" }));
    expect(screen.getByRole("button", { name: "Apply 0 changes" })).toBeDisabled();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("checkbox", { name: "Add 2 bot definitions" }));
    click("Apply 1 change");
    await waitFor(() => expect(apply).toHaveBeenCalledWith(["team"]));
    expect(await row("team")).toHaveAttribute("data-status", "ready");
  });

  it("sends sign-in to Terminal and the missing config to the repository setup", async () => {
    const api = sampleRequirements();
    const rows: Requirement[] = [
      { id: "gh", scope: "mac", name: "GitHub CLI (gh)", detail: "gh 2.62.0 · not signed in", status: "incomplete", pill: "Not signed in", action: "sign_in" },
      { id: "config", scope: "project", name: "conclave config", detail: "No .conclave/config.toml yet", status: "missing", pill: "Missing", action: "setup" },
    ];
    api.check = async () => rows;
    const terminal = vi.spyOn(api, "terminal");
    const { onSetup } = show(api);
    fireEvent.click(within(await row("gh")).getByRole("button", { name: "Sign in…" }));
    expect(terminal).toHaveBeenCalledWith("gh", null);
    fireEvent.click(within(await row("config")).getByRole("button", { name: "Set up…" }));
    expect(onSetup).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("walks Fix all through each tool and the repository's files once", async () => {
    const rows = await sampleRequirements().check();
    expect(fixAllQueue(rows)).toEqual([{ sheet: "install", tool: "codex" }, { sheet: "install", tool: "gh" }, { sheet: "repair" }, { sheet: "install", tool: "plugin" }]);
    show();
    await row("gh");
    click("Fix all…");
    expect(await screen.findByRole("dialog", { name: "Update Codex" })).toBeInTheDocument();
    click("Cancel");
    expect(await screen.findByRole("dialog", { name: "Install GitHub CLI" })).toBeInTheDocument();
  });
});

describe("diffLines", () => {
  it("marks every line of a new file as added and only the new lines of an edit", () => {
    expect(diffLines(null, "a\nb\n")).toEqual([{ kind: "add", text: "a" }, { kind: "add", text: "b" }]);
    const edit = diffLines("/target\nnode_modules\n", "/target\n# conclave\n.conclave/studio/\n");
    expect(edit.map((l) => `${l.kind}:${l.text}`)).toEqual(["same:/target", "del:node_modules", "add:# conclave", "add:.conclave/studio/"]);
    expect(diffSummary("x", edit)).toBe("+2 −1");
    expect(diffSummary(null, diffLines(null, "a\n"))).toBe("new · +1");
  });
});
