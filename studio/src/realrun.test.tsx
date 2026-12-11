import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActivityFeed } from "./components/ActivityFeed";
import { FlowScreen } from "./components/FlowScreen";
import { InboxScreen } from "./components/InboxScreen";
import { BotText } from "./components/ui";
import { ApiContext } from "./lib/api";
import { sampleApi } from "./lib/sampleApi";
import type { Activity, InboxItem } from "./lib/types";

const TASK: InboxItem = {
  card: { id: "SPEC-0001 · T3", title: "Add the done filter", stage: "tasks", holder: "po", implementer: null, status: null, grey_zones: 0, needs_you: true },
  author: "tech_lead",
  questions: [],
  errors: [],
  verify: [],
  since_ms: null,
  impact: [],
  sections: [0, 0],
};

describe("found on a real run", () => {
  it("offers to assign an unassigned task instead of accepting it", async () => {
    const assigned: string[] = [];
    const api = { ...sampleApi(), inbox: async () => [TASK], assignTask: async (task: string, role: string) => void assigned.push(`${task} -> ${role}`) };
    render(
      <ApiContext.Provider value={api}>
        <InboxScreen activity={[]} bots={{}} now={0} onOpen={() => {}} />
      </ApiContext.Provider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Assign to Backend bot/ }));
    await waitFor(() => expect(assigned).toEqual(["SPEC-0001 · T3 -> backend"]));
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
  });

  it("renders a bot's markdown instead of showing the marks", () => {
    render(<BotText testId="t" text={"**R-0002-1** uses `node:sqlite`"} />);
    expect(screen.getByTestId("t")).toHaveTextContent("R-0002-1 uses node:sqlite");
    expect(screen.getByText("R-0002-1").tagName).toBe("STRONG");
  });

  it("shows the team working live on the handoff flow", () => {
    const activity: Activity[] = [{ handoff: { from: "po", to: "backend", artifact: "SPEC-0001 · T2", stage: "tasks", note: null, at_ms: 1000 }, title: "Add the reopen route" }];
    const bots = { backend: { status: "working" as const, action: "editing server.js", streaming: "Adding the **route**", lastText: null, approval: null } };
    const { rerender } = render(<FlowScreen activity={activity} bots={bots} now={2000} repo="taskline" />);
    expect(screen.getByText("Live · 1 working")).toBeInTheDocument();
    expect(screen.getByTestId("edge-po-backend")).toHaveAttribute("data-state", "live");
    expect(screen.getByTestId("node-backend")).toHaveAttribute("data-live", "true");
    const row = screen.getByTestId("live-backend");
    expect(row).toHaveTextContent("editing server.js");
    expect(row).toHaveTextContent("SPEC-0001 · T2");
    expect(row).toHaveTextContent("Adding the route");

    rerender(<FlowScreen activity={activity} bots={{}} now={2000} repo="taskline" />);
    expect(screen.getByText("Live · idle")).toBeInTheDocument();
    expect(screen.getByTestId("edge-po-backend")).not.toHaveAttribute("data-state", "live");
    expect(screen.getByText(/Nobody is working/)).toBeInTheDocument();
  });

  it("folds a long bot message in the activity feed and renders its markdown", () => {
    const long = `**Done.** ${"The filter is in place. ".repeat(20)}`;
    const bots = { backend: { status: "idle" as const, action: null, streaming: "", lastText: long, approval: null } };
    render(<ActivityFeed activity={[]} now={0} bots={bots} />);
    const item = screen.getByTestId("live-backend");
    expect(item).toHaveTextContent("Done.");
    expect(item).not.toHaveTextContent("**");
    const more = screen.getByRole("button", { name: "Show more" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Message to the PM bot")).toBeInTheDocument();
  });
});
