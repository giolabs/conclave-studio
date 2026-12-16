// Deterministic Claude Code substitute for the desktop smoke test. It uses the real PM
// permission bridge and writes Markdown into the project the renderer just created.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const start = createInterface({ input: process.stdin });
for await (const line of start) {
  assert.match(line, /Refund approvals for support teams/);
  start.close();
  break;
}
process.stdin.pause();

const session = "5b1c2f7e-0000-4000-8000-000000000005";
function event(fields) {
  process.stdout.write(JSON.stringify({ ...fields, session_id: session }) + "\n");
}

const bridgeFlag = process.argv.indexOf("--mcp-config");
assert.ok(bridgeFlag >= 0);
const { command, args } = JSON.parse(process.argv[bridgeFlag + 1]).mcpServers.conclave;
let request = 0;
function ask(header, question, labels, followUp) {
  const options = labels.map((label) => ({ label, description: label }));
  const message = {
    jsonrpc: "2.0", id: ++request, method: "tools/call",
    params: { name: "approve", arguments: {
      tool_name: "AskUserQuestion",
      input: { questions: [{ header, question, options, multiSelect: false }, ...(followUp ? [followUp] : [])] },
    } },
  };
  const response = execFileSync(command, args, { input: JSON.stringify(message) + "\n", encoding: "utf8", timeout: 16000 });
  const verdict = JSON.parse(JSON.parse(response).result.content[0].text);
  assert.equal(verdict.behavior, "allow");
  if (followUp) assert.equal(verdict.updatedInput.answers[followUp.question], followUp.options[0].label);
  return verdict.updatedInput.answers[question];
}

async function write(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

const files = [
  ["discovery.md", ""],
  ["mvp-manifesto.md", "# MVP manifesto\n\n## What it is\nRefund approvals for support teams.\n\n## Launch agreement\nRequest, review and keep a history.\n\n## Growth after launch\nExecute approved refunds automatically.\n\n## Metrics from day 1\nTime to decision.\n"],
  ["tech-stack.md", "# Tech stack\n\n## Decisions\nWrite the audit trail in the repository.\n"],
  ["model.md", "# Data model\n\n## Entities\nRefund request and approval.\n"],
  ["business-logic.md", "# Business rules\n\n## Invariants\nStore the name of the reviewer.\n"],
  ["scrum.md", "# Plan\n\n## Epics\n### EP-1 · Request a refund\nGive support agents a clear way to request a refund.\n### EP-2 · Review the request\nRecord each decision in an audit trail.\n\n## Sprints\n### Sprint 1 · Launch workflow\nEpics: EP-1, EP-2.\n"],
];

event({ type: "system", subtype: "init", cwd: process.cwd(), model: "fixture" });
const research = "# Refund approvals\n\n## Competitors\nHelp desk workflow tools.\n";
await write(join("docs/product", files[0][0]), research);
const owner = ask("Grey zone", "Who approves refunds above the limit?", ["Team lead", "Finance reviewer"], {
  header: "Grey zone", question: "Where should approved refunds be recorded?", multiSelect: false,
  options: [{ label: "Audit log", description: "Keep a history" }, { label: "Team chat", description: "Share in chat" }],
});
assert.equal(owner, "Team lead");
files[0][1] = research + "\n## Trade-offs\nKeep the original refund system.\n\n## Grey zones\nAbove the limit: Team lead.\n\n## Growth\nAdd execution later.\n\n## Must-haves\nReview and record each decision.\n";
const reviewOptions = ["Approve and continue", "Ask for changes"];
for (const [name, contents] of files) {
  const path = join("docs/product", name);
  const question = `Approve ${name}?`;
  await write(path, contents);
  if (name === "mvp-manifesto.md") {
    await write("docs/ideas/IDEA-0001-refund-approvals.md", "---\nkind: idea\nid: IDEA-0001\nstatus: draft\n---\n# IDEA-0001: Refund approvals\n");
    assert.equal(ask("Review", question, reviewOptions), "Ask for changes");
    await write(path, contents + "\n## Audit history\nKeep declined requests in the history.\n");
  }
  if (name === "tech-stack.md") {
    await write("docs/adr/ADR-0001-audit-trail.md", "---\nkind: adr\nid: ADR-0001\nstatus: proposed\n---\n# ADR-0001: Keep the audit trail\n");
  }
  assert.equal(ask("Review", question, reviewOptions), "Approve and continue");
}
event({ type: "result", subtype: "success", is_error: false, result: "Product documentation is ready." });
