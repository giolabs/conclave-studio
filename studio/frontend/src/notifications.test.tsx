// Next steps and notifications: what the PO is told to do after a bot finishes, and where.
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FlowScreen } from "./components/FlowScreen";
import { NextStepCard } from "./components/NextStep";
import { NoticeBell, NoticeToasts } from "./components/notify/Notifications";
import type { BotLive, Bots, Envelope } from "./lib/bots";
import { nextSteps, proposals, suggestedCommands, useNextSteps } from "./lib/nextSteps";
import { type Notice, TOAST_MS, cardNotices, noticeFor, toasts } from "./lib/notices";
import { type Notices, NoticesContext } from "./lib/useNotices";
import type { Activity, BoardCard, NextAction, Planned } from "./lib/types";

const PM_SAID = `✓ SPRINT-000 is active.

Recommended order: FS-005 → FS-001 → FS-002

\`\`\`
git add conclave/ && git commit -m "conclave: plan sprint 0"
/conclave-dev FS-005        # start on the develop branch
/conclave-dev FS-001        # base scaffold
/conclave-dev --loop        # autonomous loop over the sprint
/conclave-close             # at the end of the sprint
\`\`\`
Logs are in /tmp/run.log and /Users/gio/notes.`;

const idle = (lastText: string): BotLive => ({ status: "idle", action: null, streaming: "", lastText, approval: null });

const ADR: BoardCard = { id: "ADR-0012", title: "Auth with Clerk", stage: "adr", holder: "po", implementer: null, status: "proposed", grey_zones: 0, needs_you: true };
const HANDED: Activity = { title: "Auth with Clerk", handoff: { from: "tech_lead", to: "po", artifact: "ADR-0012", stage: "adr", note: null, at_ms: 1000 } };

const action = (over: Partial<NextAction>): NextAction => ({ kind: "unknown", artifact: null, area: null, paths: [], command: null, why: null, from: "pm", ...over });
const DEV_005: Planned = {
  action: action({ kind: "implement", artifact: "FS-005", area: "api", command: "/conclave-dev FS-005" }),
  route: { runner: { type: "bot", role: "backend", worktree: "FS-005" }, rule: "area", reason: "the backend handles implement:api" },
};
const DEV_001: Planned = {
  action: action({ kind: "implement", artifact: "FS-001", command: "/conclave-dev FS-001" }),
  route: { runner: { type: "choose", candidates: [{ role: "backend", reason: "" }, { role: "frontend", reason: "" }, { role: "designer", reason: "" }] }, rule: "po_picks", reason: "" },
};
const DEPLOY: Planned = {
  action: action({ command: "/deploy staging" }),
  route: { runner: { type: "choose", candidates: [{ role: "pm", reason: "" }, { role: "qa", reason: "" }] }, rule: "po_picks", reason: "" },
};

describe("next steps", () => {
  it("reads the commands a bot suggests, with their comments, and skips paths and git", () => {
    expect(suggestedCommands(PM_SAID)).toEqual([
      { command: "/conclave-dev FS-005", note: "start on the develop branch" },
      { command: "/conclave-dev FS-001", note: "base scaffold" },
      { command: "/conclave-dev --loop", note: "autonomous loop over the sprint" },
      { command: "/conclave-close", note: "at the end of the sprint" },
    ]);
    expect(suggestedCommands("Run `conclave check SPEC-0004` next.\nconclave check SPEC-0004 # verify")).toEqual([{ command: "conclave check SPEC-0004", note: "verify" }]);
  });

  it("sends what the bots proposed to the core, typed steps before commands, never conclave accept", () => {
    const spec = action({ kind: "write_spec", artifact: "ADR-0012", from: null });
    const bots: Bots = { pm: idle(PM_SAID), tech_lead: { ...idle("conclave accept ADR-0012"), next: [spec] }, qa: { ...idle("/review"), status: "working" } };
    expect(proposals(bots)).toEqual([
      { from: "pm", command: "/conclave-dev FS-005" },
      { from: "pm", command: "/conclave-dev FS-001" },
      { from: "pm", command: "/conclave-dev --loop" },
      { from: "tech_lead", action: spec },
    ]);
    expect(proposals({ tech_lead: idle("conclave accept ADR-0012") })).toEqual([]);
  });

  it("puts what waits for the PO first, then the routed actions with the reason", () => {
    const bots: Bots = { qa: { ...idle(""), status: "waiting_for_po", approval: { requestId: "r1", action: "Run a shell command", details: { kind: "command", command: "npm" }, reason: null } } };
    const steps = nextSteps([ADR], [HANDED], bots, [DEV_005, DEV_001]);
    expect(steps.map((s) => s.title)).toEqual(["Answer the QA bot", "Review ADR-0012 and accept it", "Run /conclave-dev FS-005", "Run /conclave-dev FS-001"]);
    expect(steps[0].action).toEqual({ kind: "open", target: { permission: { role: "qa", id: "r1", sessionId: undefined } } });
    expect(steps[1]).toMatchObject({ from: "tech_lead", at: 1000, command: "conclave accept ADR-0012", action: { kind: "open", target: { document: "ADR-0012" } } });
    expect(steps[2]).toMatchObject({ from: "pm", detail: "The Backend bot handles api", action: { kind: "dispatch", planned: DEV_005 } });
    expect(steps[3].detail).toBe("More than one bot can do it: pick one");
    expect(nextSteps([ADR], [HANDED], bots, [DEV_005], new Set([steps[0].key, "card:ADR-0012"])).map((s) => s.key)).toEqual(["do:pm:implement:FS-005:/conclave-dev FS-005"]);
  });

  it("opens the document for an action only the PO can take", () => {
    const accept: Planned = { action: action({ kind: "accept", artifact: "ADR-0012" }), route: { runner: { type: "po", document: "ADR-0012" }, rule: "po_only", reason: "" } };
    expect(nextSteps([], [], {}, [accept])[0]).toMatchObject({ detail: "Only you can do this", action: { kind: "open", target: { document: "ADR-0012" } } });
  });

  it("runs a routed step with its bot and asks the PO only when the core can't decide", () => {
    const steps = nextSteps([ADR], [HANDED], {}, [DEV_005, DEV_001, DEPLOY]);
    const onDo = vi.fn();
    const onCopy = vi.fn();
    render(<NextStepCard steps={steps} now={121_000} onDo={onDo} onAsk={() => {}} onDismiss={() => {}} onCopy={onCopy} />);
    expect(screen.getByTestId("next-step")).toHaveTextContent("Review ADR-0012 and accept it");
    expect(screen.getByTestId("next-step")).toHaveTextContent("from the Tech Lead bot · 2m");
    fireEvent.click(screen.getByTitle("Copy the command"));
    expect(onCopy).toHaveBeenCalledWith("conclave accept ADR-0012");
    fireEvent.click(screen.getByText("Open ADR-0012"));
    expect(onDo).toHaveBeenCalledWith(steps[0], undefined, false);
    fireEvent.click(screen.getByLabelText("Following step"));
    expect(screen.queryByLabelText("Bot that runs it")).toBeNull();
    fireEvent.click(screen.getByText("Run with the Backend"));
    expect(onDo).toHaveBeenLastCalledWith(steps[1], undefined, false);
    fireEvent.click(screen.getByLabelText("Following step"));
    const pick = screen.getByLabelText("Bot that runs it");
    expect(pick).toHaveValue("");
    expect([...pick.querySelectorAll("option")].map((o) => o.value)).toEqual(["", "backend", "frontend", "designer"]);
    expect(screen.getByText("Run").closest("button")).toBeDisabled();
    fireEvent.change(pick, { target: { value: "frontend" } });
    fireEvent.click(screen.getByLabelText("Remember for this kind of task"));
    fireEvent.click(screen.getByText("Run"));
    expect(onDo).toHaveBeenLastCalledWith(steps[2], "frontend", true);
    fireEvent.click(screen.getByLabelText("Following step"));
    expect(screen.getByTestId("next-step")).toHaveTextContent("Studio doesn't know this command: pick the bot");
    expect(screen.queryByLabelText("Remember for this kind of task")).toBeNull();
  });

  it("asks the core for routes and dispatches through it, never a bot of its own", async () => {
    const api = { nextActions: vi.fn(async () => [DEV_005, DEV_001]), dispatchAction: vi.fn(async () => "backend" as const) };
    const go = vi.fn();
    const { result } = renderHook(() => useNextSteps("/repo", [], [], { pm: idle(PM_SAID) }, api, go, () => {}));
    await waitFor(() => expect(result.current.steps).toHaveLength(2));
    expect(api.nextActions).toHaveBeenCalledWith(proposals({ pm: idle(PM_SAID) }));
    result.current.act(result.current.steps[1]);
    expect(go).toHaveBeenCalledWith({ screen: "board" });
    expect(api.dispatchAction).not.toHaveBeenCalled();
    result.current.act(result.current.steps[0]);
    expect(api.dispatchAction).toHaveBeenCalledWith(DEV_005.action, null, false);
    await waitFor(() => expect(go).toHaveBeenLastCalledWith({ bot: "backend" }));
  });

  it("asks for nothing before a repository is open", () => {
    const api = { nextActions: vi.fn(async () => [DEV_005]), dispatchAction: vi.fn(async () => "backend" as const) };
    const onError = vi.fn();
    const { result } = renderHook(() => useNextSteps(undefined, [], [], {}, api, vi.fn(), onError));
    expect(api.nextActions).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.steps).toEqual([]);
  });

  it("shows the steps on the flow and tells the PO's card what is next", () => {
    const steps = nextSteps([], [], { pm: idle(PM_SAID) }, [DEV_005]);
    render(<FlowScreen activity={[]} bots={{ pm: idle(PM_SAID) }} now={0} repo="flowstore" steps={steps} />);
    expect(screen.getByTestId("next-steps")).toHaveTextContent("Run /conclave-dev FS-005");
    expect(screen.getByTestId("node-po")).toHaveTextContent("next: Run /conclave-dev FS-005");
    expect(screen.getByTestId("node-pm")).toHaveTextContent("done: SPRINT-000 is active.");
  });
});

const env = (event: Envelope["event"], bot: Envelope["bot"] = "qa"): Envelope => ({ v: 6, bot, event });

describe("notifications", () => {
  it("makes one for what needs the PO or ends a run, and none for the rest", () => {
    const asked = noticeFor({}, env({ type: "approval_requested", request_id: "r1", action: { kind: "command", command: "npm run e2e" }, reason: null }), 5);
    expect(asked).toMatchObject({ kind: "needs_you", title: "The QA bot needs your OK", target: { screen: "inbox" }, approval: { requestId: "r1" } });
    const done = noticeFor({ pm: idle(PM_SAID) }, env({ type: "turn_completed", ok: true, summary: "", duration_ms: null, cost_usd: null }, "pm"), 5);
    expect(done).toMatchObject({ kind: "finished", title: "The PM bot finished", body: "SPRINT-000 is active.", target: { bot: "pm" } });
    const failed = noticeFor({}, env({ type: "turn_completed", ok: false, summary: "usage limit", duration_ms: null, cost_usd: null }, "frontend"), 5);
    expect(failed).toMatchObject({ kind: "error", target: { bot: "frontend" } });
    expect(noticeFor({}, env({ type: "text_delta", text: "hi" }), 5)).toBeNull();
    expect(noticeFor({}, env({ type: "action_started", call_id: "c", action: { kind: "read_file", path: "a.rs" } }), 5)).toBeNull();
  });

  it("notices a document that starts to wait for the PO", () => {
    const before = { ...ADR, holder: "tech_lead" as const, needs_you: false };
    expect(cardNotices([before], [ADR], [HANDED], 9)).toMatchObject([{ kind: "needs_you", from: "tech_lead", title: "ADR-0012 is ready for you", target: { document: "ADR-0012" } }]);
    expect(cardNotices([ADR], [ADR], [HANDED], 9)).toEqual([]);
  });

  it("keeps a toast that needs the PO until it is handled, and fades the others", () => {
    const asked = noticeFor({}, env({ type: "approval_requested", request_id: "r1", action: { kind: "command", command: "npm" }, reason: null }), 0) as Notice;
    const done = noticeFor({}, env({ type: "turn_completed", ok: true, summary: "Done", duration_ms: null, cost_usd: null }, "pm"), 0) as Notice;
    const waiting: Bots = { qa: { ...idle(""), approval: { requestId: "r1", action: "Run a shell command", details: { kind: "command", command: "npm" }, reason: null } } };
    expect(toasts([asked, done], new Set(), waiting, [], 1000).map((n) => n.kind)).toEqual(["needs_you", "finished"]);
    expect(toasts([asked, done], new Set(), waiting, [], TOAST_MS + 1).map((n) => n.kind)).toEqual(["needs_you"]);
    expect(toasts([asked, done], new Set(), {}, [], TOAST_MS + 1)).toEqual([]);
    expect(toasts([asked], new Set([asked.id]), waiting, [], 1000)).toEqual([]);
  });

  it("opens permission details from the toast before asking for a decision", () => {
    const asked = noticeFor({}, env({ type: "approval_requested", request_id: "r1",
      action: { kind: "command", command: "grep -n test harness/fsh.toml" }, reason: null }), 0)!;
    const notices: Notices = { all: [asked], toasts: [asked], unread: 1, now: 0, native: false,
      setNative: vi.fn(), open: vi.fn(), close: vi.fn(), readAll: vi.fn(), onEvent: vi.fn() };
    render(<NoticesContext.Provider value={notices}><NoticeToasts /></NoticesContext.Provider>);
    expect(screen.getByText("Asks to Run a shell command")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review a permission" }));
    expect(notices.open).toHaveBeenCalledWith(asked);
  });

  it("counts unread ones on the bell and opens the right screen from the center", () => {
    const done = noticeFor({}, env({ type: "turn_completed", ok: true, summary: "Planned SPRINT-04", duration_ms: null, cost_usd: null }, "pm"), 0) as Notice;
    const notices: Notices = { all: [done], toasts: [], unread: 1, now: 60_000, native: true, setNative: vi.fn(), open: vi.fn(), close: vi.fn(), readAll: vi.fn(), onEvent: vi.fn() };
    render(
      <NoticesContext.Provider value={notices}>
        <NoticeBell />
      </NoticesContext.Provider>,
    );
    expect(screen.getByTestId("notice-count")).toHaveTextContent("1");
    fireEvent.click(screen.getByTestId("notice-bell"));
    fireEvent.click(screen.getByText("The PM bot finished"));
    expect(notices.open).toHaveBeenCalledWith(done);
  });
});
