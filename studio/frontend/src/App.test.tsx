import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";
import { ActivityFeed } from "./components/ActivityFeed";
import { BoardView } from "./components/BoardView";
import { activityVerb, ago } from "./lib/format";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./lib/sample";
import { STAGES } from "./lib/types";

describe("Team board", () => {
  it("shows the seven pipeline columns with their cards", () => {
    render(<BoardView cards={SAMPLE_BOARD.cards} />);
    const names = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(names).toEqual(["Idea", "ADR", "Spec", "Tasks", "Code", "Review", "Done"]);
    expect(STAGES).toHaveLength(7);
    const adr = screen.getByRole("region", { name: "ADR" });
    expect(within(adr).getByText("Auth with Clerk")).toBeInTheDocument();
    expect(within(adr).getByText("2")).toBeInTheDocument();
  });

  it("marks the cards that wait for the PO", () => {
    render(<BoardView cards={SAMPLE_BOARD.cards} />);
    expect(screen.getByTestId("card-ADR-0005")).toHaveAttribute("data-needs-you", "true");
    expect(screen.getByTestId("card-ADR-0006")).toHaveAttribute("data-needs-you", "false");
    expect(screen.getByText("2 need you")).toBeInTheDocument();
    expect(within(screen.getByTestId("card-ADR-0006")).getByText("3 grey zones")).toBeInTheDocument();
  });
});

describe("Activity", () => {
  it("lists handoffs newest first, with who did what", () => {
    render(<ActivityFeed activity={SAMPLE_BOARD.activity} now={SAMPLE_NOW} />);
    const items = within(screen.getByRole("complementary", { name: "Activity" })).getAllByRole("listitem");
    expect(items).toHaveLength(SAMPLE_BOARD.activity.length);
    expect(items[0]).toHaveTextContent("Tech Lead bot");
    expect(items[0]).toHaveTextContent("handed it to you");
    expect(items[0]).toHaveTextContent("now");
    expect(items[4]).toHaveTextContent("1h");
  });

  it("explains an empty feed", () => {
    render(<ActivityFeed activity={[]} now={SAMPLE_NOW} />);
    expect(screen.getByText(/No handoffs yet/)).toBeInTheDocument();
  });

  it("words handoffs from the sender's side", () => {
    const base = SAMPLE_BOARD.activity[0];
    expect(activityVerb(base)).toBe("handed it to you");
    expect(activityVerb({ ...base, handoff: { ...base.handoff, from: "po", to: "tech_lead", note: "Compare Auth0" } })).toBe("requested changes: Compare Auth0");
    expect(activityVerb({ ...base, handoff: { ...base.handoff, from: "po", to: "po", stage: "done" } })).toBe("approved it");
    expect(activityVerb({ ...base, handoff: { ...base.handoff, from: "pm", to: "tech_lead", stage: "adr" } })).toBe("handed it to the Tech Lead bot");
    expect([ago(0, 30_000), ago(0, 5 * 60_000), ago(0, 3 * 3_600_000), ago(0, 2 * 86_400_000)]).toEqual(["now", "5m", "3h", "2d"]);
  });
});

describe("App", () => {
  it("shows the sample board outside Tauri, with the team and an inbox count", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Team board" })).toBeInTheDocument();
    const team = screen.getByRole("list", { name: "Team" });
    expect(within(team).getAllByRole("listitem")).toHaveLength(7);
    expect(within(team).getByText("Human")).toBeInTheDocument();
  });
});
