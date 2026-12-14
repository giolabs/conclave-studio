import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app, dialog } from "electron";
import { createDesktopWindow } from "./window.mjs";

const card = '[data-testid="card-SPEC-0001"]';
const tour = "conclave-studio-tour";
const runFixture = new URL("../src-tauri/fixtures/claude/edit-file.jsonl", import.meta.url);

function spec(title) {
  return `---
kind: spec
id: SPEC-0001
type: feature
status: draft
---
# SPEC-0001: ${title}

## Why
Exercise the desktop transport.

## Scope
A checkout fixture.

## Business rules
1. Keep the checkout available.

## Requirements
### Requirement: Show checkout
Show the current document.
#### Scenario: Open checkout
Show the checkout specification.

## Tasks
1. Read the checkout specification.

## Open questions
`;
}

async function until(read, label) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`The Electron smoke test did not find ${label}.`);
}

function visible(window, expression, label) {
  return until(() => window.webContents.executeJavaScript(expression), label);
}

function invoke(window, command, args = {}) {
  return window.webContents.executeJavaScript(
    `window.conclaveDesktop.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`,
  );
}

async function fixture(dir) {
  const repo = join(dir, "repo");
  const dataDir = join(dir, "data");
  const bin = join(dir, "bin");
  const folder = join(repo, "docs", "specs");
  const file = join(folder, "SPEC-0001-checkout.md");
  await Promise.all([mkdir(folder, { recursive: true }), mkdir(dataDir), mkdir(bin), mkdir(join(repo, ".conclave"), { recursive: true })]);
  execFileSync("git", ["init", "--quiet", repo]);
  await Promise.all([
    writeFile(file, spec("Checkout before edit")),
    copyFile(new URL("../../.conclave/config.toml", import.meta.url), join(repo, ".conclave", "config.toml")),
    writeFile(join(dataDir, "onboarding-done"), "1\n"),
    writeFile(join(bin, "login-shell"), '#!/bin/sh\nprintf %s "$PATH"\n', { mode: 0o755 }),
    writeFile(join(bin, "claude"), `#!/bin/sh
case "$1" in
  --version) echo "2.0.0 (Claude Code)" ;;
  auth) echo '{"loggedIn":true}' ;;
  *) IFS= read -r prompt; cat "$ELECTRON_SMOKE_RUN" ;;
esac
`, { mode: 0o755 }),
  ]);
  return { repo, file, dataDir, backendEnv: {
    ...process.env,
    HOME: dir,
    SHELL: join(bin, "login-shell"),
    PATH: `${bin}:/usr/bin:/bin`,
    ELECTRON_SMOKE_RUN: decodeURIComponent(runFixture.pathname),
  } };
}

async function verifyBoard(window, file) {
  const titleIs = (title) => `document.querySelector(${JSON.stringify(card + " h3")})?.textContent === ${JSON.stringify(title)}`;
  await visible(window, titleIs("Checkout before edit"), "the real repository card");
  await window.webContents.executeJavaScript(
    `localStorage.setItem(${JSON.stringify(tour)}, JSON.stringify({ offered: true, seen: [] }));
    Array.from(document.querySelectorAll('[role="dialog"] button'))
      .find((button) => button.textContent.trim() === "Not now")?.click();
    globalThis.studioReloadMarker = true`,
  );
  // Editors can save to a temporary file and rename it over the original Markdown.
  await writeFile(`${file}.tmp`, spec("Checkout after edit"));
  await rename(`${file}.tmp`, file);
  const editedAt = Date.now();
  await visible(window, titleIs("Checkout after edit"), "the edited repository card");
  assert.equal(await window.webContents.executeJavaScript("globalThis.studioReloadMarker"), true);
  console.log(`Electron: the real board rendered a Markdown edit in ${Date.now() - editedAt} ms without reloading.`);
}

async function verifyScreens(window) {
  await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(card)}).click()`);
  await visible(window, 'document.querySelector(\'[data-tour="document"]\')?.innerText.includes("Checkout after edit")', "Document detail");
  for (const [label, marker] of [
    ["Documents", '[data-tour="documents"]'],
    ["Decision inbox", '[data-tour="inbox-list"]'],
    ["Handoff flow", '[data-tour="flow-map"]'],
    ["Team settings", '[data-tour="team"]'],
    ["Requirements", '[data-tour="requirements"]'],
  ]) {
    await visible(window, `(() => {
      const button = Array.from(document.querySelectorAll("nav button"))
        .find((item) => item.textContent.trim().startsWith(${JSON.stringify(label)}));
      if (!button) { document.querySelector('[aria-label="Show sidebar"]')?.click(); return false; }
      button.click();
      return true;
    })()`, `the ${label} navigation button`);
    await visible(window, `!!document.querySelector(${JSON.stringify(marker)})`, label);
  }
}

async function verifyApproval(window, file) {
  const original = dialog.showMessageBox;
  const responses = [1, 0];
  dialog.showMessageBox = async (_window, options) => {
    assert.match(options.message, /Accept SPEC-0001/);
    assert.equal(options.cancelId, 1);
    assert.match(await readFile(file, "utf8"), /status: draft/);
    return { response: responses.shift() };
  };
  try {
    assert.equal(await invoke(window, "accept", { id: "SPEC-0001" }), null);
    assert.match(await readFile(file, "utf8"), /status: draft/);
    assert.equal(await invoke(window, "accept", { id: "SPEC-0001" }), "ready");
    assert.match(await readFile(file, "utf8"), /status: ready/);
    assert.equal(responses.length, 0);
  } finally {
    dialog.showMessageBox = original;
  }
}

async function verifyBot(window) {
  await window.webContents.executeJavaScript(`
    globalThis.studioBotEvents = [];
    void window.conclaveDesktop.listen("bot-event", (envelope) => globalThis.studioBotEvents.push(envelope.event.type));
  `);
  await invoke(window, "run_bot", { role: "pm", prompt: "Smoke-test the checkout" });
  await visible(window, 'globalThis.studioBotEvents.includes("turn_completed")', "a completed Claude fixture turn");
  assert.equal(await window.webContents.executeJavaScript('globalThis.studioBotEvents.includes("session_started")'), true);
  const history = await invoke(window, "bot_history");
  assert.ok(history.some(({ bot, event }) => bot === "pm" && event?.type === "turn_completed"));
}

async function verifyDesktop() {
  // macOS limits Unix-domain socket paths, including the repository path in the Claude bridge.
  const dir = await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "cs-e-"));
  let desktop;
  try {
    const { file, ...options } = await fixture(dir);
    desktop = await createDesktopWindow({ ...options, show: false });
    const { window } = desktop;
    assert.equal(await window.webContents.executeJavaScript("typeof window.require"), "undefined");
    await assert.rejects(invoke(window, "host_quit_message"), /Invalid desktop command/);
    await verifyBoard(window, file);
    await verifyScreens(window);
    console.log("Electron: document detail, library, inbox, handoffs, team and requirements opened.");
    await verifyApproval(window, file);
    console.log("Electron: cancel and accept returned through the native dialog boundary.");
    await verifyBot(window);
    console.log("Electron: the Rust bot event stream reached the UI and was saved to history.");
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

app.setName("Conclave Studio Electron Smoke Test");
// Let the test report an assertion even if cleanup closes the only window.
app.on("window-all-closed", () => {});
setTimeout(() => {
  console.error("Timed out waiting for the Electron desktop smoke test.");
  app.exit(1);
}, 60_000).unref();
app.whenReady().then(verifyDesktop).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
