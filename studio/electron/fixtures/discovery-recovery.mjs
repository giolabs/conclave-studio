// A pair of deterministic CLI stand-ins. The actual Electron IPC, Rust runner, checkpoint,
// Claude permission socket and Codex JSON-RPC question response are used by the smoke test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const codex = process.argv[2] === "app-server";
const first = process.env.ELECTRON_RECOVERY_FIRST;
const reset = Number(process.env.ELECTRON_RECOVERY_RESET);
const research = "# Refund approvals\n\n## Competitors\nA saved research checkpoint.\n";
const title = "Preserve refunds across sessions";
const session = "5b1c2f7e-0000-4000-8000-000000000009";
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
let id = 0;

function emit(value) { console.log(JSON.stringify(value)); }
function notify(method, params) { emit({ method, params }); }
function claude(fields) { emit({ ...fields, session_id: session }); }
async function next() {
  const packet = await lines.next();
  assert.equal(packet.done, false, "request expected from Studio");
  return JSON.parse(packet.value);
}
function codexQuota(block) {
  return {
    primary: { usedPercent: block ? 100 : 17, windowDurationMins: 300, resetsAt: reset },
    secondary: { usedPercent: 20, windowDurationMins: 10080, resetsAt: reset + 86400 },
    rateLimitReachedType: block ? "rate_limit_reached" : null,
  };
}
function claudeQuota(block) {
  claude({ type: "rate_limit_event", rate_limit_info: { status: block ? "rejected" : "allowed", resetsAt: reset, rateLimitType: "seven_day" } });
}
function end(ok, summary) {
  if (codex) {
    notify("turn/completed", { turn: { status: ok ? "completed" : "failed", error: ok ? null : { message: summary } } });
  } else {
    claude({ type: "result", subtype: ok ? "success" : "error_during_execution", is_error: !ok, result: summary, errors: ok ? [] : [summary] });
  }
}
async function ask(header, question, labels) {
  const questions = [{ header, question, multiSelect: false, options: labels.map((label) => ({ label, description: label })) }];
  if (codex) {
    const request = `question-${++id}`;
    notify("item/tool/call", {}); // Plain notifications cannot satisfy a user question.
    emit({ id: request, method: "item/tool/call", params: { threadId: session, turnId: "turn-1", callId: request, tool: "AskUserQuestion", arguments: { questions } } });
    const response = await next();
    assert.equal(response.id, request);
    assert.equal(response.result.success, true);
    return JSON.parse(response.result.contentItems[0].text).answers[question];
  }
  const flag = process.argv.indexOf("--mcp-config");
  assert.ok(flag >= 0);
  const { command, args } = JSON.parse(process.argv[flag + 1]).mcpServers.conclave;
  const response = execFileSync(command, args, {
    input: JSON.stringify({
      jsonrpc: "2.0", id: ++id, method: "tools/call", params: {
        name: "approve", arguments: { tool_name: "AskUserQuestion", input: { questions } },
      },
    }) + "\n", encoding: "utf8", timeout: 16000,
  });
  const verdict = JSON.parse(JSON.parse(response).result.content[0].text);
  assert.equal(verdict.behavior, "allow");
  return verdict.updatedInput.answers[question];
}
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}
async function start() {
  if (!codex) {
    if (process.argv.includes("--no-session-persistence")) {
      claudeQuota(false);
      end(true, "OK");
      return null;
    }
    const message = await next();
    claude({ type: "system", subtype: "init", cwd: process.cwd(), model: "fixture" });
    return message.message.content[0].text;
  }
  const init = await next();
  assert.equal(init.method, "initialize");
  emit({ id: init.id, result: {} });
  assert.equal((await next()).method, "initialized");
  const message = await next();
  if (message.method === "account/rateLimits/read") {
    emit({ id: message.id, result: { rateLimits: codexQuota(false) } });
    return null;
  }
  assert.equal(message.method, "thread/start");
  assert.equal(init.params.capabilities.experimentalApi, true);
  assert.equal(message.params.dynamicTools[0].name, "AskUserQuestion");
  emit({ id: message.id, result: { thread: { id: session } } });
  notify("thread/started", { thread: { id: session } });
  const turn = await next();
  assert.equal(turn.method, "turn/start");
  emit({ id: turn.id, result: { turn: { id: "turn-1" } } });
  return turn.params.input[0].text;
}

const prompt = await start();
if (prompt !== null) {
  assert.match(prompt, new RegExp(title));
  const runtime = codex ? "codex" : "claude";
  if (runtime === first) {
    await put("docs/product/discovery.md", research);
    assert.equal(await ask("Grey zone", "Who approves the refund?", ["Finance", "Support"]), "Finance");
    assert.equal(await ask("Review", "Approve discovery.md?", ["Approve and continue", "Ask for changes"]), "Approve and continue");
    if (codex) notify("account/rateLimits/updated", { rateLimits: codexQuota(true) }); else claudeQuota(true);
    end(false, "Usage limit reached");
  } else {
    assert.match(prompt, /Recover the saved Discovery/);
    assert.match(prompt, /"Who approves the refund\?": "Finance"/);
    assert.match(prompt, /"Approve discovery\.md\?": "Approve and continue"/);
    assert.equal(await readFile("docs/product/discovery.md", "utf8"), research);
    const files = ["mvp-manifesto.md", "tech-stack.md", "model.md", "business-logic.md", "scrum.md"];
    for (const file of codex ? files.slice(0, 1) : files) {
      await put(join("docs/product", file), `# ${file}\n\nDecision from preserved brief: Finance.\n`);
      assert.equal(await ask("Review", `Approve ${file}?`, ["Approve and continue", "Ask for changes"]), "Approve and continue");
    }
    if (codex) {
      notify("account/rateLimits/updated", { rateLimits: codexQuota(true) });
      end(false, "Usage limit reached");
    } else {
      end(true, "Discovery complete");
    }
  }
}
process.stdin.destroy();
