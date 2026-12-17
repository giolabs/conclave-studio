import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const command = "pnpm build";
const prompt = readFileSync(0, "utf8");
const task = process.env.STUDIO_PERMISSION_TASK ?? "3";
if (!prompt.includes(`Implement task ${task} of SPEC-0001`)) throw new Error(`Expected SPEC-0001 · T${task}`);

function emit(data) {
  process.stdout.write(JSON.stringify(data) + "\n");
}

emit({ type: "system", subtype: "init", session_id: `permission-flow-t${task}`, model: "fixture" });
const config = JSON.parse(process.argv[process.argv.indexOf("--mcp-config") + 1]);
const server = config.mcpServers.conclave;
const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
  name: "approve", arguments: { tool_name: "Bash", input: { command }, tool_use_id: "build-workspace" },
} };
const bridge = spawnSync(server.command, server.args, {
  input: JSON.stringify(request) + "\n", encoding: "utf8", timeout: 60_000,
});
if (bridge.status !== 0) throw new Error(bridge.error?.message ?? bridge.stderr);
const response = JSON.parse(JSON.parse(bridge.stdout).result.content[0].text);
if (response.behavior !== "allow" || response.updatedInput.command !== command) throw new Error("The requested command was not approved");

writeFileSync(process.env.STUDIO_PERMISSION_RESULT, process.cwd());
emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "build-workspace", name: "Bash", input: { command } }] } });
emit({ type: "result", subtype: "success", is_error: false, result: "Fixture build completed after the permission was granted." });
