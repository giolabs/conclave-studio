import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InboxScreen } from "./components/InboxScreen";
import { BotText } from "./components/ui";
import { ApiContext } from "./lib/api";
import { sampleApi } from "./lib/sampleApi";
import type { InboxItem } from "./lib/types";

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
});
