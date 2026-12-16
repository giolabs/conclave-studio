import assert from "node:assert/strict";
import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const mode = process.env.ELECTRON_BUDGET_TEST;
const model = process.argv[process.argv.indexOf("--model") + 1];
assert.equal(model, mode === "tokens" ? "opus" : "sonnet");
const lines = createInterface({ input: process.stdin });
for await (const line of lines) {
  assert.match(line, /Budgeted Discovery/);
  break;
}
const session_id = "5b1c2f7e-0000-4000-8000-000000000088";
const emit = (o) => console.log(JSON.stringify({ session_id, ...o }));
emit({ type: "system", subtype: "init", model });
const usage = (id, input_tokens, cache_read_input_tokens) => emit({
  type: "assistant", message: { id, content: [], usage: { input_tokens, output_tokens: 8, cache_read_input_tokens } },
});
if (mode === "tokens") {
  usage("cached", 10, 3_200_000);
  const signal = join(process.env.HOME, "cross-token-cap");
  for (;;) {
    try { await access(signal); break; } catch (error) { if (error.code !== "ENOENT") throw error; }
    await delay(40);
  }
  usage("fresh", 3_000_000, 0);
}
await delay(12_000);
await writeFile(join(process.env.HOME, "ran-past-budget"), "the process was not stopped");
