// Next steps and notifications: what the PO is told to do after a bot finishes, and where.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FlowScreen } from "./components/FlowScreen";
import { NextStepCard } from "./components/NextStep";
import { NoticeBell } from "./components/notify/Notifications";
import type { BotLive, Bots, Envelope } from "./lib/bots";
import { botFor, nextSteps, suggestedCommands } from "./lib/nextSteps";
import { type Notice, TOAST_MS, cardNotices, noticeFor, toasts } from "./lib/notices";
import { type Notices, NoticesContext } from "./lib/useNotices";
import type { Activity, BoardCard } from "./lib/types";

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

  it("puts what waits for the PO first, then a finished bot's suggestions", () => {
    const bots: Bots = {
      pm: idle(PM_SAID),
      qa: { ...idle(""), status: "waiting_for_po", approval: { requestId: "r1", action: "running npm" } },
    };
    const steps = nextSteps([ADR], [HANDED], bots);
    expect(steps.map((s) => s.title)).toEqual(["Answer the QA bot", "Review ADR-0012 and accept it", "Run /conclave-dev FS-005", "Run /conclave-dev FS-001", "Run /conclave-dev --loop"]);
    expect(steps[1]).toMatchObject({ from: "tech_lead", at: 1000, command: "conclave accept ADR-0012", action: { kind: "open", target: { document: "ADR-0012" } } });
    expect(steps[2]).toMatchObject({ from: "pm", detail: "start on the develop branch", action: { kind: "run", role: "backend", label: "FS-005", command: "/conclave-dev FS-005" } });
    expect(nextSteps([ADR], [HANDED], bots, new Set(["answer:qa", "card:ADR-0012"])).map((s) => s.key)[0]).toBe("run:pm:/conclave-dev FS-005");
  });

  it("never offers conclave accept as a command to run: accepting stays the PO's click", () => {
    expect(nextSteps([], [], { tech_lead: idle("conclave accept ADR-0012") })).toEqual([]);
  });

  it("shows one step at a time on the board, with a pager and its command", () => {
    const steps = nextSteps([ADR], [HANDED], { pm: idle(PM_SAID) });
    const onDo = vi.fn();
    const onCopy = vi.fn();
    render(<NextStepCard steps={steps} now={121_000} onDo={onDo} onAsk={() => {}} onDismiss={() => {}} onCopy={onCopy} />);
    expect(screen.getByTestId("next-step")).toHaveTextContent("Review ADR-0012 and accept it");
    expect(screen.getByTestId("next-step")).toHaveTextContent("from the Tech Lead bot · 2m");
    fireEvent.click(screen.getByTitle("Copy the command"));
    expect(onCopy).toHaveBeenCalledWith("conclave accept ADR-0012");
    fireEvent.click(screen.getByText("Open ADR-0012"));
    expect(onDo).toHaveBeenCalledWith(steps[0], undefined);
    fireEvent.click(screen.getByLabelText("Following step"));
    expect(screen.getByTestId("next-step")).toHaveTextContent("Run /conclave-dev FS-005");
    expect(screen.getByLabelText("Bot that runs it")).toHaveValue("backend");
    fireEvent.change(screen.getByLabelText("Bot that runs it"), { target: { value: "frontend" } });
    fireEvent.click(screen.getByText("Run"));
    expect(onDo).toHaveBeenLastCalledWith(steps[1], "frontend");
  });

  it("sends a command to the bot that fits it, not always to the one that suggested it", () => {
    const task: BoardCard = { id: "SPEC-0004-T2", title: "Token check", stage: "tasks", holder: "po", implementer: "frontend", status: null, grey_zones: 0, needs_you: true };
    expect(botFor("/conclave-dev FS-005", "pm", [])).toEqual({ role: "backend", label: "FS-005" });
    expect(botFor("/conclave-dev --loop", "pm", [])).toEqual({ role: "backend", label: null });
    expect(botFor("/implement SPEC-0004-T2", "pm", [task])).toEqual({ role: "frontend", label: "SPEC-0004-T2" });
    expect(botFor("/review PR-41", "backend", [])).toEqual({ role: "qa", label: "PR-41" });
    expect(botFor("/conclave-close", "pm", [])).toEqual({ role: "pm", label: null });
    expect(botFor("conclave check SPEC-0004", "tech_lead", [])).toEqual({ role: "tech_lead", label: "SPEC-0004" });
  });

  it("shows the steps on the flow and tells the PO's card what is next", () => {
    const steps = nextSteps([], [], { pm: idle(PM_SAID) });
    render(<FlowScreen activity={[]} bots={{ pm: idle(PM_SAID) }} now={0} repo="flowstore" steps={steps} />);
    expect(screen.getByTestId("next-steps")).toHaveTextContent("Run /conclave-dev FS-005");
    expect(screen.getByTestId("node-po")).toHaveTextContent("next: Run /conclave-dev FS-005");
    expect(screen.getByTestId("node-pm")).toHaveTextContent("done: SPRINT-000 is active.");
  });
});

const env = (event: Envelope["event"], bot: Envelope["bot"] = "qa"): Envelope => ({ v: 5, bot, event });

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
    const waiting: Bots = { qa: { ...idle(""), approval: { requestId: "r1", action: "npm" } } };
    expect(toasts([asked, done], new Set(), waiting, [], 1000).map((n) => n.kind)).toEqual(["needs_you", "finished"]);
    expect(toasts([asked, done], new Set(), waiting, [], TOAST_MS + 1).map((n) => n.kind)).toEqual(["needs_you"]);
    expect(toasts([asked, done], new Set(), {}, [], TOAST_MS + 1)).toEqual([]);
    expect(toasts([asked], new Set([asked.id]), waiting, [], 1000)).toEqual([]);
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
