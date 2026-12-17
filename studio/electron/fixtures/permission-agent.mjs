import { spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const command = "pnpm build";
const prompt = readFileSync(0, "utf8");
const task = process.env.STUDIO_PERMISSION_TASK ?? "3";
const governing = process.env.STUDIO_DEVIATION_DOCUMENT ?? "SPEC-0001";
if (!prompt.includes(`Implement task ${task} of SPEC-0001`)) throw new Error(`Expected SPEC-0001 · T${task}`);

function emit(data) {
  process.stdout.write(JSON.stringify(data) + "\n");
}

emit({ type: "system", subtype: "init", session_id: `permission-flow-t${task}`, model: "fixture" });
const config = JSON.parse(process.argv[process.argv.indexOf("--mcp-config") + 1]);
const server = config.mcpServers.conclave;

function ask(tool, input) {
  const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
    name: "approve", arguments: { tool_name: tool, input, tool_use_id: tool },
  } };
  const bridge = spawnSync(server.command, server.args, {
    input: JSON.stringify(request) + "\n", encoding: "utf8", timeout: 60_000,
  });
  if (bridge.status !== 0) throw new Error(bridge.error?.message ?? bridge.stderr);
  return JSON.parse(JSON.parse(bridge.stdout).result.content[0].text);
}

const files = {
  "apps/web/next.config.ts": "export default { reactStrictMode: true }\n",
  "apps/api/package.json": '{\n  "name": "fixture-api"\n}\n',
};
for (const [path, content] of Object.entries(files)) {
  if (ask("Write", { file_path: resolve(path), content }).behavior !== "allow") throw new Error("An in-scope write was refused");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
if (ask("Write", { file_path: resolve("../outside-task.txt"), content: "outside" }).behavior !== "deny") {
  throw new Error("The bridge allowed a write outside the task worktree");
}
const parent = governing.startsWith("ADR") ? "docs/adr" : "docs/specs";
const document = readdirSync(parent).find((file) => file.startsWith(governing));
if (!document || ask("Edit", { file_path: resolve(parent, document), old_string: "#", new_string: "##" }).behavior !== "deny") {
  throw new Error("The bridge allowed an edit to a governing document");
}
const question = {
  header: governing,
  question: `${governing} conflict: replacing the approved app scaffold would change apps/web. How should T${task} proceed?`,
  options: [
    { label: "Keep the approved plan", description: "Implement the scaffold within the accepted scope." },
    { label: "Pause for revision", description: "Wait for an accepted change to the governing document." },
  ],
  multiSelect: false,
};
const decision = ask("AskUserQuestion", { questions: [question] });
if (decision.behavior !== "allow" || !JSON.stringify(decision.updatedInput.answers).includes("Keep the approved plan")) {
  throw new Error("The deviation did not get the expected answer");
}
const response = ask("Bash", { command });
if (response.behavior !== "allow" || response.updatedInput.command !== command) throw new Error("The requested command was not approved");

execFileSync("git", ["add", "--", ...Object.keys(files)]);
execFileSync("git", ["-c", "user.name=Studio smoke", "-c", "user.email=studio@example.invalid", "commit", "-qm", "Implement fixture task"]);
writeFileSync(process.env.STUDIO_PERMISSION_RESULT, process.cwd());
emit({ type: "assistant", message: { content: [{ type: "tool_use", id: "build-workspace", name: "Bash", input: { command } }] } });
emit({ type: "result", subtype: "success", is_error: false, result: "Fixture build completed after the permission was granted." });
