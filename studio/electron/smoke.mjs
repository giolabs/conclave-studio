import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign, verify as verifySignature } from "node:crypto";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { appendFile, cp, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { app, dialog } from "electron";
import { createDesktopWindow } from "./window.mjs";
import { stageArchitectureRepo } from "./fixtures/architecture.mjs";

const card = '[data-testid="card-SPEC-0001"]';
const tour = "conclave-studio-tour";
const runFixture = new URL("../backend/fixtures/claude/edit-file.jsonl", import.meta.url);
const discoveryFixture = new URL("./fixtures/discovery-pm.mjs", import.meta.url);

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

const pmAssignment = { recommendations: [{ task: "SPEC-0001 · T1", role: "backend", reason: "The checkout work belongs to Backend." }] };
const assignmentTurn = [
  { type: "system", subtype: "init", session_id: "pm-task-recommendation" },
  { type: "assistant", message: { content: [{ type: "text", text: "Here is the recommendation." }] } },
  { type: "result", subtype: "success", is_error: false, result: "Task recommendation complete.", structured_output: pmAssignment },
].map((message) => JSON.stringify(message)).join("\n");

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
  *) if [ -n "$ELECTRON_DISCOVERY_PM" ]; then
       exec "$ELECTRON_SMOKE_NODE" "$ELECTRON_DISCOVERY_PM" "$@"
     fi
     IFS= read -r prompt
     case "$prompt" in
       *"Recommend a single implementing bot"*)
         cat <<'ASSIGNMENT_TURN'
${assignmentTurn}
ASSIGNMENT_TURN
         ;;
       *) cat "$ELECTRON_SMOKE_RUN" ;;
     esac ;;
esac
`, { mode: 0o755 }),
  ]);
  return { repo, file, dataDir, backendEnv: {
    ...process.env,
    HOME: dir,
    SHELL: join(bin, "login-shell"),
    PATH: `${bin}:/usr/bin:/bin`,
    ELECTRON_SMOKE_RUN: decodeURIComponent(runFixture.pathname),
    ELECTRON_SMOKE_NODE: process.env.npm_node_execpath ?? execFileSync("/usr/bin/which", ["node"], { encoding: "utf8" }).trim(),
    ELECTRON_DISCOVERY_PM: "",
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

async function verifyFileExplorer(window, repo, file) {
  const panel = ".studio-explorer-panel";
  const field = ".studio-explorer-filter input";
  const select = (path) => visible(window, `(() => {
    const row = document.querySelector(${JSON.stringify(`[role="treeitem"][title="${path}"]`)});
    if (!row) return false;
    row.click();
    return true;
  })()`, path);

  await clickText(window, "Files");
  await visible(window, `document.querySelector("${panel}")?.tagName === "ASIDE"`, "the docked file explorer");
  await enter(window, field, "does-not-exist");
  await visible(window, `document.querySelector("${panel}")?.innerText.includes("No files match")`, "the empty filter result");
  await clickText(window, "Clear filter");
  await enter(window, field, "example.rs");
  await select("src/example.rs");
  await visible(window, `document.querySelector(".studio-explorer-preview pre")?.innerText.includes("fn main() {}")`, "the read-only Rust preview");
  assert.match(await window.webContents.executeJavaScript('document.querySelector(".studio-explorer-item[aria-selected=true]").innerText'), /Untracked/);
  // A hidden smoke-test window cannot access the system clipboard.
  await window.webContents.executeJavaScript(`
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (value) => { globalThis.studioCopiedPath = value; },
    })
  `);
  try {
    await clickText(window, "Copy relative path");
    await visible(window, 'globalThis.studioCopiedPath === "src/example.rs"', "the copied relative path");
  } finally {
    await window.webContents.executeJavaScript('delete navigator.clipboard.writeText; delete globalThis.studioCopiedPath');
  }
  await clickText(window, "Show in Finder");
  await until(async () => (await readFile(join(repo, "..", "reveal.log"), "utf8").catch(() => "")).trim().endsWith("/repo/src/example.rs"), "the file passed to Finder");

  await enter(window, field, "logo.bin");
  await select("logo.bin");
  await visible(window, `document.querySelector("${panel}")?.innerText.includes("Binary file")`, "the binary state");
  await enter(window, field, "vanishing.txt");
  await visible(window, `!!document.querySelector('[role="treeitem"][title="vanishing.txt"]')`, "the file before deletion");
  await rm(join(repo, "vanishing.txt"));
  await select("vanishing.txt");
  await visible(window, `document.querySelector("${panel}")?.innerText.includes("no longer available")`, "the missing file state");

  await window.webContents.executeJavaScript(`document.querySelector("${panel} [aria-label='Close file explorer']").click()`);
  await visible(window, `!document.querySelector("${panel}") && document.activeElement?.classList.contains("studio-explorer-trigger")`, "focus restored to Files");
  await window.webContents.executeJavaScript(
    `document.querySelector(${JSON.stringify(card)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`,
  );
  await clickText(window, "Show in file explorer");
  await visible(window, 'document.querySelector(".studio-explorer-recognized")?.textContent === "Recognized SPEC"', "the card’s resolved SPEC");
  assert.equal(await window.webContents.executeJavaScript('document.querySelector(".studio-explorer-path").textContent'), "docs/specs/SPEC-0001-checkout.md");
  await clickText(window, "Open document");
  await visible(window, `document.querySelector('[data-tour="document"]')?.innerText.includes("Checkout after edit")`, "the SPEC document detail");
  await navigateWorkspace(window, "board");

  window.setSize(900, 600);
  await clickText(window, "Files");
  await visible(window, 'document.querySelector(".studio-explorer-overlay")?.getAttribute("role") === "dialog"', "the compact modal drawer");
  await visible(window, `(() => {
    const bounds = document.querySelector(".studio-explorer-overlay")?.getBoundingClientRect();
    return bounds?.top === 48 && bounds.right === innerWidth && bounds.bottom === innerHeight;
  })()`, "the compact drawer aligned to the right edge below the title bar");
  await enter(window, field, "checkout");
  await visible(window, `!!document.querySelector('[role="treeitem"][title="docs/specs/SPEC-0001-checkout.md"]')`, "the filtered SPEC in the compact tree");
  await window.webContents.executeJavaScript(`document.querySelector("${field}").focus()`);
  const press = (keyCode) => {
    window.webContents.sendInputEvent({ type: "keyDown", keyCode });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode });
  };
  press("Down");
  await visible(window, `document.activeElement.matches('[role="treeitem"]')`, "Arrow Down moving focus into the tree");
  press("End");
  await visible(window, 'document.activeElement.title === "docs/specs/SPEC-0001-checkout.md"', "End focusing the last matching file");
  press("Enter");
  await visible(window, 'document.querySelector(".studio-explorer-recognized")?.textContent === "Recognized SPEC"', "keyboard selection of the SPEC");
  press("Escape");
  await visible(window, `!document.querySelector("${panel}") && document.activeElement?.classList.contains("studio-explorer-trigger")`, "Escape closing the drawer and restoring focus");
  window.setSize(1512, 950);

  const relative = "docs/specs/SPEC-0001-checkout.md";
  await assert.rejects(invoke(window, "repo_files", { checkout: join(repo, "..") }), /open repository changed/);
  await assert.rejects(invoke(window, "repo_file_preview", { checkout: repo, path: "../reveal.log" }), /inside the open repository/);
  assert.equal((await readFile(file, "utf8")).includes("Checkout after edit"), true);
  console.log("Electron: the Team Board explorer filtered real Git files, previewed code and binary files, resolved a SPEC, and restored focus in both layouts.");
}

async function selectTheme(window, theme) {
  const current = await window.webContents.executeJavaScript("document.documentElement.dataset.theme");
  if (current !== theme) {
    await visible(window, `(() => {
      const button = document.querySelector('button[aria-label="Switch to ${theme} theme"]');
      if (!button) return false;
      button.click();
      return true;
    })()`, `the ${theme} theme control`);
  }
  await visible(window, `document.documentElement.dataset.theme === "${theme}"`, `the ${theme} theme`);
}

async function verifyGraphiteMenu(window) {
  const project = 'button[aria-label="Switch repository"]';
  await visible(window, `document.querySelector(${JSON.stringify(project)})?.innerText.includes("Local repository")`, "the Graphite repository switcher");
  const groups = await window.webContents.executeJavaScript(`[...document.querySelectorAll(".studio-sidebar-navigation > [data-nav-group]")]
    .map(group => [group.dataset.navGroup, [...group.querySelectorAll("[data-screen]")].map(link => link.dataset.screen)])`);
  assert.deepEqual(groups, [
    ["work", ["board", "roadmap", "sprints"]],
    ["executions", ["operations", "flow"]],
    ["decisions", ["inbox"]],
    ["project", ["documents", "requirements", "slop", "security"]],
  ]);
  assert.equal(await window.webContents.executeJavaScript('document.querySelector("[data-screen=team]").textContent.trim()'), "Team settings");
  await navigateWorkspace(window, "flow");
  await visible(window, '!!document.querySelector("[data-tour=flow-map]") && document.querySelector("[data-nav-group=executions] > button").ariaExpanded === "true"', "Handoff flow inside the expanded Executions group");
  await navigateWorkspace(window, "roadmap");
  await visible(window, '!!document.querySelector("[data-tour=roadmap]")', "Roadmap inside Work");
  await navigateWorkspace(window, "sprints");
  await visible(window, '!!document.querySelector("[data-tour=sprints]")', "Sprints inside Work");
  await navigateWorkspace(window, "board");
  await visible(window, '!!document.querySelector(".graphite-board-workspace")', "Team board restored");
  await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(project)}).click()`);
  await visible(window, 'document.querySelector("[aria-label=Repositories][data-slot=popover-content]")?.innerText.includes("Add repository")', "project actions in the switcher");
  await clickText(window, "Hide sidebar");
  await visible(window, `(() => {
    const button = document.querySelector('button[aria-label="Show sidebar"]');
    if (!button) return false;
    button.click();
    return true;
  })()`, "the collapsed sidebar and its restore action");
  await visible(window, `!!document.querySelector(${JSON.stringify(project)})`, "the restored Graphite sidebar");
  const style = await window.webContents.executeJavaScript(`(() => {
    const sidebar = getComputedStyle(document.querySelector(".studio-sidebar"));
    const active = getComputedStyle(document.querySelector(".studio-sidebar nav [aria-current=page]"));
    return [sidebar.backgroundColor, sidebar.fontFamily, active.backgroundColor];
  })()`);
  assert.equal(style[0], "rgb(239, 237, 231)");
  assert.match(style[1], /Poppins/);
  assert.equal(style[2], "rgb(248, 231, 219)");
  const avatars = await window.webContents.executeJavaScript(`[...document.querySelectorAll(".studio-sidebar-team .studio-avatar-disc")]
    .map((disc) => getComputedStyle(disc).backgroundImage)`);
  assert.equal(avatars.length, 7);
  assert.match(avatars[0], /246, 160, 102/);
  assert.ok(avatars.slice(1).every((gradient) => gradient === avatars[1]));
  assert.notEqual(avatars[0], avatars[1]);
}

async function openLanguage(window, scope, language) {
  const selector = `${scope} .studio-language-trigger`;
  await visible(window, `(() => {
    const trigger = document.querySelector(${JSON.stringify(selector)});
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`, "the language selector");
  await visible(window, `!!document.querySelector('.studio-language-popover button[lang="${language}"]')`, "the available language");
}

async function changeLanguage(window, label, code, marker) {
  const reloaded = new Promise((resolve) => window.webContents.once("did-finish-load", resolve));
  await clickText(window, label);
  await reloaded;
  await visible(window, `document.documentElement.lang === "${code}" && !document.querySelector(".graphite-splash") && (${marker})`, `the ${code} renderer after reload`);
}

async function verifyLegalDocument(window, label, excerpt, closeLabel = "Close") {
  const dialog = '.studio-legal-dialog[data-open]';
  await clickText(window, label);
  await visible(window, `(() => {
    const open = document.querySelector(${JSON.stringify(dialog)});
    return open?.querySelector("[data-slot=dialog-title]")?.textContent === ${JSON.stringify(label)}
      && open.querySelector("article")?.innerText.includes(${JSON.stringify(excerpt)});
  })()`, `the full ${label} text`);
  await visible(window, `(() => {
    const close = document.querySelector(${JSON.stringify(dialog)} + " button[aria-label]");
    if (close?.getAttribute("aria-label") !== ${JSON.stringify(closeLabel)}) return false;
    close.click();
    return true;
  })()`, `the ${label} dialog close button`);
  await visible(window, `!document.querySelector(${JSON.stringify(dialog)}) && document.activeElement?.textContent === ${JSON.stringify(label)}`, `focus returning to ${label}`);
}

async function verifyWelcomeLanguages(window) {
  await verifyLegalDocument(window, "Privacy", "Retention and deletion");
  await openLanguage(window, ".graphite-welcome", "es");
  assert.equal(await window.webContents.executeJavaScript(
    'document.querySelector(".studio-language-popover button[aria-pressed=true]").textContent.trim()',
  ), "English");
  await changeLanguage(window, "Español", "es", 'document.querySelector(".graphite-welcome h1")?.innerText.includes("Bienvenido") && !document.querySelector(".intro")');
  await visible(window, 'document.querySelector(".graphite-language-notice")?.innerText.includes("español")', "the Spanish language confirmation");
  await verifyLegalDocument(window, "Privacidad", "Retención y eliminación", "Cerrar");
  await verifyLegalDocument(window, "Términos de uso", "operador legal", "Cerrar");
  await openLanguage(window, ".graphite-welcome", "en");
  await changeLanguage(window, "English", "en", 'document.querySelector(".graphite-welcome h1")?.innerText.includes("Welcome")');
}

async function verifyHelpAndSettings(window, repo) {
  const press = (keyCode) => {
    window.webContents.sendInputEvent({ type: "keyDown", keyCode });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode });
  };
  await clickText(window, "Help");
  await visible(window, '!!document.querySelector(".studio-help-popover")', "the Graphite Help popover");
  press("Down");
  press("Escape");
  await visible(window, 'document.activeElement.matches(".studio-help-trigger") && !document.querySelector(".studio-help-popover[data-open]")', "focus returning to Help");
  await clickText(window, "Help");
  await clickText(window, "Keyboard shortcuts");
  const table = 'document.querySelector("[data-testid=keyboard-shortcuts]")';
  await visible(window, `${table}?.querySelectorAll("tbody tr").length === 6`, "the standalone shortcut table");
  async function filter(value) {
    await window.webContents.executeJavaScript(`(() => {
      const input = ${table}.querySelector("input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  }
  await filter("Esc");
  await visible(window, `${table}.querySelectorAll("tbody tr").length === 2`, "the Esc shortcut matches");
  await filter("print");
  await visible(window, `${table}.querySelector(".studio-shortcuts-empty")?.innerText.includes("print")`, "the no-matches state");
  await clickText(window, "Clear search");
  await visible(window, `${table}.querySelectorAll("tbody tr").length === 6`, "the restored shortcut table");

  await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Sidebar settings"]').click()`);
  await clickText(window, "Appearance and language");
  const appearance = 'document.querySelector("[data-testid=appearance-language]")';
  await visible(window, `${appearance}?.querySelector(".studio-appearance-config code")?.textContent.includes('lang = "en"')`, "the current repository document language");
  await openLanguage(window, "[data-testid=appearance-language]", "es");
  await changeLanguage(window, "Español", "es", `${appearance}?.innerText.includes("Apariencia e idioma")`);
  assert.equal(await invoke(window, "repo_path"), repo);
  assert.equal(await invoke(window, "repo_document_language"), "en");
  await clickText(window, "Tablero del equipo");
  await clickText(window, "Archivos");
  await visible(window, 'document.querySelector(".studio-explorer-scroll")?.innerText.includes("Sin seguimiento")', "the Spanish Git file states");
  await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Cerrar explorador de archivos"]').click()`);
  await clickText(window, "Ayuda");
  await clickText(window, "Atajos de teclado");
  await visible(window, `${table}?.querySelector("h1")?.textContent === "Atajos de teclado"`, "the localized shortcut table");
  await clickText(window, "Ayuda");
  await clickText(window, "Manual de instrucciones");
  await visible(window, 'document.querySelector(".studio-manual h1")?.textContent === "Manual de instrucciones"', "the Spanish instruction manual");
  await clickText(window, "Leer el prólogo");
  await visible(window, 'document.querySelector("#prologue")?.innerText.includes("¿Hacia dónde queremos llegar?")', "the Spanish prologue");
  await enter(window, ".studio-manual-search input", "configurá");
  await visible(window, 'document.querySelector(".studio-manual-results")?.innerText.includes("Configurá Studio y abrí un repositorio")', "an accent-insensitive chapter search");
  await window.webContents.executeJavaScript('document.querySelector(".studio-manual-results > button").click()');
  await visible(window, 'document.querySelector(".studio-manual-chapter [lang=es] ol")?.innerText.includes("Continuá en modo local")', "the Spanish chapter instructions");
  await clickText(window, "Leer la referencia completa en inglés");
  await visible(window, 'document.querySelector(".studio-manual-chapter [lang=en]")?.innerText.includes("On first launch")', "the full reference");
  await clickText(window, "Siguiente capítulo");
  await visible(window, 'document.querySelector(".studio-manual-chapter h2")?.textContent === "Ubicate en el workspace"', "next chapter navigation");
  await clickText(window, "Siguiente capítulo");
  await verifyManualIllustration(window, "Tablero del equipo", "próximo paso");
  await clickText(window, "Architecture Preview");
  await verifyManualIllustration(window, "Capas de la arquitectura propuesta", "ADR relacionado");
  await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Ajustes del menú lateral"]').click()`);
  await clickText(window, "Apariencia e idioma");
  await changeLanguage(window, "Use English", "en", `${appearance}?.innerText.includes("Appearance and language")`);
  assert.equal(await invoke(window, "repo_path"), repo);
  await clickText(window, "Help");
  await clickText(window, "Instruction manual");
  await visible(window, 'document.querySelector(".studio-manual h1")?.textContent === "Instruction manual"', "the English instruction manual");
  await clickText(window, "Read the prologue");
  await visible(window, 'document.querySelector("#prologue")?.innerText.includes("Where are we headed?")', "the English prologue");
  await clickText(window, "Architecture Preview");
  await verifyManualIllustration(window, "Proposed architecture", "related ADR");
  await navigateWorkspace(window, "board");
  await visible(window, '!!document.querySelector(".graphite-board-workspace")', "the same board after both changes");
  console.log("Electron: the Help menu restored keyboard focus, shortcut filtering and both manuals worked, and the language changes kept the repository and its document language.");
}

async function verifyManualIllustration(window, alt, caption) {
  const didLoad = await visible(window, `(() => {
    const figure = document.querySelector(".studio-manual-figure");
    if (!figure) return false;
    const image = figure.querySelector("img");
    figure.scrollIntoView({ block: "nearest" });
    return image?.complete && image.naturalWidth > 0;
  })()`, "an offline manual illustration");
  assert.ok(didLoad);
  const [readAlt, readCaption] = await window.webContents.executeJavaScript(`(() => {
    const figure = document.querySelector(".studio-manual-figure");
    return [figure.querySelector("img").alt, figure.querySelector("figcaption").textContent];
  })()`);
  assert.ok(readAlt.includes(alt));
  assert.ok(readCaption.includes(caption));
  await window.webContents.executeJavaScript('document.querySelector(".studio-manual-figure-trigger").click()');
  await visible(window, '!!document.querySelector(".studio-manual-image-dialog img")', "the enlarged manual illustration");
  await window.webContents.executeJavaScript('document.querySelector(".studio-manual-image-dialog button").click()');
  await visible(window, '!document.querySelector(".studio-manual-image-dialog[data-open]")', "dismissal of the enlarged illustration");
}

async function verifyScreens(window) {
  await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(card)}).click()`);
  await visible(window, 'document.querySelector(\'[data-tour="document"]\')?.innerText.includes("Checkout after edit")', "Document detail");
  for (const [screen, marker] of [
    ["documents", '[data-tour="documents"]'],
    ["inbox", '[data-tour="inbox-list"]'],
    ["flow", '[data-tour="flow-map"]'],
    ["team", '[data-tour="team"]'],
    ["requirements", '[data-tour="requirements"]'],
  ]) {
    await navigateWorkspace(window, screen);
    await visible(window, `!!document.querySelector(${JSON.stringify(marker)})`, screen);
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
    await until(async () => {
      const items = await invoke(window, "inbox_items");
      return items.some(({card, task}) => card.id === "SPEC-0001 · T1" && task?.proposal?.role === "backend");
    }, "the PM recommendation after accepting the SPEC");
    const history = await invoke(window, "bot_history");
    const pmMessages = history.filter(({ bot, event }) => bot === "pm" && event?.type === "text").map(({ event }) => event.text);
    assert.deepEqual(pmMessages, ["Recommendations for SPEC-0001 are ready in Decision Inbox."]);
  } finally {
    dialog.showMessageBox = original;
  }
}

async function verifyBot(window) {
  await window.webContents.executeJavaScript(`
    globalThis.studioBotEvents = [];
    void window.conclaveDesktop.listen("bot-event", (envelope) => globalThis.studioBotEvents.push(envelope.event.type));
  `);
  await until(async () => {
    try {
      await invoke(window, "run_bot", { role: "pm", prompt: "Smoke-test the checkout" });
      return true;
    } catch (error) {
      if (!String(error).includes("pm is already running")) throw error;
      return false;
    }
  }, "the PM available for another run");
  await visible(window, 'globalThis.studioBotEvents.includes("turn_completed")', "a completed Claude fixture turn");
  assert.equal(await window.webContents.executeJavaScript('globalThis.studioBotEvents.includes("session_started")'), true);
  const history = await invoke(window, "bot_history");
  assert.ok(history.some(({ bot, event }) => bot === "pm" && event?.type === "turn_completed"));
}

async function verifyOperationsRoom(window, repo) {
  const select = (query, value) => visible(window, `(() => {
    const button = [...document.querySelectorAll(${JSON.stringify(query)})].find(item =>
      !item.disabled && item.textContent.trim() === ${JSON.stringify(value)});
    if (!button) return false;
    button.focus();
    button.click();
    return true;
  })()`, value);
  const heading = '.ops-room h1';
  const drawer = '.ops-drawer';
  const timeline = '.ops-feed';
  const markdown = join(repo, 'docs', 'operations-notes.md');
  const draft = join(repo, 'docs', 'specs', 'SPEC-4321-operations.md');
  const originalMessageBox = dialog.showMessageBox;
  try {
    await navigateWorkspace(window, "operations");
    await visible(window, `document.querySelector(${JSON.stringify(heading)})?.textContent === "Operations room"`, "the operations room");
    await visible(window, `document.querySelector(${JSON.stringify(timeline)})?.innerText.includes("Smoke-test the checkout")`, "the recorded PM conversation");
    await select('.ops-filter-row button', 'Messages');
    assert.equal(await window.webContents.executeJavaScript('document.querySelectorAll(".ops-feed .ops-file").length'), 0);
    await select('.ops-filter-row button', 'Documents');
    await writeFile(markdown, "# Support notes\n\nOne message from the new Markdown file.\n");
    await visible(window, 'document.querySelector(".ops-feed .ops-file:last-child") && document.querySelector(".ops-feed").innerText.includes("Support notes")', "a new Markdown document in the running workspace");
    await visible(window, `(() => {
      const card = [...document.querySelectorAll(".ops-feed .ops-file")].find(card => card.innerText.includes("Support notes"));
      if (!card) return false;
      card.querySelector("button").click();
      return true;
    })()`, "opening the Markdown preview");
    await visible(window, `document.querySelector(${JSON.stringify(drawer)})?.innerText.includes("One message from the new Markdown file.")`, "the Markdown body in the drawer");
    await select('.ops-drawer button', 'Open in Documents');
    await visible(window, 'document.querySelector(".ops-reader")?.innerText.includes("One message from the new Markdown file.")', "the Markdown opened in Documents");
    await navigateWorkspace(window, "operations");
    await writeFile(draft, spec("Approve an operations decision").replaceAll("SPEC-0001", "SPEC-4321"));
    await appendFile(join(repo, ".conclave", "studio", "events.jsonl"), JSON.stringify({
      type: "handoff", from: "tech_lead", to: "po", artifact: "SPEC-4321", stage: "spec", note: null, at_ms: Date.now(),
    }) + "\n");
    await select('.ops-filter-row button', 'Decisions');
    await visible(window, `(() => {
      const card = [...document.querySelectorAll(".ops-decision")].find(card => card.innerText.includes("Approve an operations decision"));
      if (!card) return false;
      card.querySelector("button").click();
      return true;
    })()`, "the pending decision drawer");
    await select('.ops-drawer button', 'Open in Decision inbox');
    await visible(window, 'document.querySelector(".studio-inbox-detail h2")?.textContent === "Approve an operations decision"', "the selected decision in the Inbox");
    await navigateWorkspace(window, "operations");
    await visible(window, `(() => {
      const card = [...document.querySelectorAll(".ops-decision")].find(card => card.innerText.includes("Approve an operations decision"));
      if (!card) return false;
      card.querySelector("button").click();
      return true;
    })()`, "the pending decision reopened");
    const confirmations = [1, 0];
    dialog.showMessageBox = async () => ({ response: confirmations.shift() });
    await select('.ops-drawer button', 'Accept');
    await visible(window, '!!document.querySelector(".ops-drawer") && !document.querySelector(".ops-primary").disabled', "the drawer after cancelling approval");
    assert.match(await readFile(draft, "utf8"), /status: draft/);
    await select('.ops-drawer button', 'Accept');
    await until(async () => /status: ready/.test(await readFile(draft, "utf8")), "the Markdown saved through native confirmation");
    assert.equal(confirmations.length, 0);
    await selectTheme(window, "dark");
    assert.equal(await window.webContents.executeJavaScript('getComputedStyle(document.querySelector(".ops-room")).backgroundColor'), "rgb(21, 21, 19)");
    await selectTheme(window, "light");
    assert.equal(await window.webContents.executeJavaScript('getComputedStyle(document.querySelector(".ops-room")).backgroundColor'), "rgb(246, 244, 239)");
    console.log("Electron: Operations room replayed a real bot fixture, previewed newly written Markdown, linked the selected Inbox item, and accepted only after native confirmation in Graphite.");
  } finally {
    dialog.showMessageBox = originalMessageBox;
    await rm(markdown, { force: true });
    await rm(draft, { force: true });
  }
}

async function verifyLiveDecisionReview() {
  const dir = await mkdtemp(join("/tmp", "cs-inbox-"));
  let desktop;
  try {
    const { repo, dataDir, backendEnv } = await fixture(dir);
    const adr = join(repo, "docs/adr/ADR-0006-auth.md");
    await mkdir(join(repo, "docs/adr"));
    const draft = [
      "---", "kind: adr", "id: ADR-0006", "status: proposed", "applies_to: [src/**]", "---",
      "# ADR-0006: Review the authentication policy", "", "## Context", "- [?] How is the rule checked?", "",
    ].join("\n");
    await writeFile(adr, draft);
    await writeFile(join(dir, "bin", "claude"), `#!/bin/sh
case "$1" in
  --version) echo "2.0.0 (Claude Code)"; exit 0 ;;
  auth) echo '{"loggedIn":true}'; exit 0 ;;
esac
IFS= read -r prompt
echo '{"type":"system","subtype":"init","session_id":"session-review","model":"fixture"}'
case "$prompt" in
  *'Fill in the grey zones'*)
    tmp="docs/adr/ADR-0006-auth.md.tmp"
    sed 's/\\[?\\] How is the rule checked?/Use the repository checks./' docs/adr/ADR-0006-auth.md > "$tmp"
    printf '\n## Open questions\n- [ ] **Which check should we use?**\n  - → a) A build check\n  - → b) A review check ★\n' >> "$tmp"
    mv "$tmp" docs/adr/ADR-0006-auth.md
    sleep 5
    ;;
  *'do not edit any file'*)
    echo '{"type":"assistant","message":{"content":[{"type":"text","text":"The build check catches the issue earlier."}]}}'
    ;;
  *) exit 1 ;;
esac
echo '{"type":"result","subtype":"success","is_error":false,"result":"Complete"}'
`, { mode: 0o755 });
    desktop = await createDesktopWindow({ repo, dataDir, backendEnv, show: false });
    const { window } = desktop;
    await visible(window, '!!document.querySelector(".studio-sidebar")', "the review workspace");
    await window.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(tour)}, JSON.stringify({ offered: true, seen: [] })); document.querySelectorAll('[role=dialog] button').forEach(button => { if (button.textContent === "Not now") button.click(); });`);
    await navigateWorkspace(window, "inbox");
    await visible(window, 'document.querySelector(".studio-inbox-detail h2")?.textContent === "Review the authentication policy"', "the Tech Lead draft without a handoff");
    await visible(window, 'document.querySelector(".studio-inbox-detail")?.innerText.includes("Context")', "the section containing the placeholder");
    await clickText(window, "Ask the Tech Lead bot to fill them in");
    await visible(window, 'document.querySelector(`[aria-label="Review result"]`)?.innerText.includes("Review in progress")', "the running review");
    await visible(window, 'document.querySelector(".studio-inbox-detail fieldset")?.innerText.includes("A review check")', "the new question and its arrow options without leaving the inbox");
    assert.match(await window.webContents.executeJavaScript('document.querySelector(".studio-inbox-detail legend strong")?.textContent'), /Which check/);
    assert.ok(!(await invoke(window, "bot_replay")).some(({ bot, event }) => bot === "tech_lead" && event.type === "turn_completed"),
      "the questionnaire refreshed before the Tech Lead finished");
    await visible(window, 'document.querySelector(`[aria-label="Review result"]`)?.innerText.includes("Review complete")', "the review result");
    const patch = await window.webContents.executeJavaScript('document.querySelector(`pre[aria-label="Markdown changes"]`)?.innerText');
    assert.match(patch, /-- \[\?\] How is the rule checked\?/);
    assert.match(patch, /\+- Use the repository checks\./);
    await visible(window, '!!document.querySelector("[data-testid=notice-count]")', "unread notifications after the review");
    await window.webContents.executeJavaScript('document.querySelector("[data-testid=notice-bell]").click()');
    await visible(window, '!!document.querySelector(".studio-notice-center")', "the notification center");
    assert.equal(await window.webContents.executeJavaScript('getComputedStyle(document.querySelector(".studio-notice-center")).getPropertyValue("app-region")'), "no-drag");
    await clickText(window, "Mark all read");
    await visible(window, '!document.querySelector("[data-testid=notice-count]")', "the cleared unread badge");
    const noticeKey = JSON.stringify(`conclave-studio-notices:${await invoke(window, "repo_path")}`);
    const storedNotices = await window.webContents.executeJavaScript(`JSON.parse(localStorage.getItem(${noticeKey}) ?? "[]")`);
    assert.ok(storedNotices.length > 0 && storedNotices.every(({ read }) => read));
    await window.webContents.executeJavaScript('document.querySelector("[data-testid=notice-bell]").click()');
    await visible(window, 'document.querySelector(".studio-inbox-detail h2")?.textContent === "Review the authentication policy"', "the decision remains pending after marking notices read");
    const before = await readFile(adr, "utf8");
    await clickText(window, "Ask Tech Lead bot");
    await visible(window, '!!document.querySelector(".studio-decision-chat input:enabled")', "the Tech Lead chat after the edit finishes");
    await enter(window, 'input[aria-label="Ask Tech Lead bot about ADR-0006"]', "Why run it in the build?");
    await visible(window, `(() => {
      const button = document.querySelector('.studio-decision-chat button[aria-label="Send question"]:enabled');
      if (!button) return false;
      button.click();
      return true;
    })()`, "the enabled Send question control");
    await visible(window, 'document.querySelector(".studio-decision-chat")?.innerText.includes("The build check catches the issue earlier.")', "the Tech Lead explanation inside the inbox");
    assert.equal(await readFile(adr, "utf8"), before);
    await enter(window, '.studio-inbox-detail input[placeholder^="Add a note"]', "Compare both options first");
    await clickText(window, "Request changes");
    await visible(window, 'document.querySelector(".studio-inbox-layout")?.innerText.includes("Nothing waits for you")', "the decision returned to the Tech Lead");
    const log = await readFile(join(repo, ".conclave/studio/events.jsonl"), "utf8");
    assert.ok(log.trim().split("\n").map(JSON.parse).some((entry) => entry.artifact === "ADR-0006" &&
      entry.from === "po" && entry.to === "tech_lead" && entry.note === "Compare both options first"));
    console.log("Electron: Decision inbox showed the missing section, tracked the live review, showed the Markdown changes, and cleared unread notifications while keeping the decision pending.");
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function verifyPermissionFlow() {
  const dir = await mkdtemp(join("/tmp", "cs-permission-"));
  let desktop;
  try {
    const { repo, file, dataDir, backendEnv } = await fixture(dir);
    const flowstore = process.env.CONCLAVE_SMOKE_FLOWSTORE;
    const task = flowstore ? 2 : 3;
    const artifact = `SPEC-0001 · T${task}`;
    const taskCard = `[data-testid="card-${artifact}"]`;
    const taskTitle = flowstore ? "Crear los cinco apps" : "Add shared packages";
    if (flowstore) {
      await rm(file);
      await Promise.all([
        cp(join(flowstore, "docs"), join(repo, "docs"), { recursive: true }),
        cp(join(flowstore, ".conclave/team"), join(repo, ".conclave/team"), { recursive: true }),
        copyFile(join(flowstore, ".conclave/config.toml"), join(repo, ".conclave/config.toml")),
      ]);
    } else {
      const title = "Shared package scaffold";
      await writeFile(file, spec(title).replace("status: draft", "status: ready").replace(
        "1. Read the checkout specification.", "1. Create the workspace.\n2. Add the apps.\n3. Add shared packages. → verify: `pnpm build`",
      ));
    }
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "-c", "user.name=Studio smoke", "-c", "user.email=studio@example.invalid", "commit", "-qm", "Set up SPEC-0001"]);
    await writeFile(join(dir, "bin", "claude"), `#!/bin/sh
case "$1" in
  --version) echo '2.0.0 (Claude Code)'; exit 0 ;;
  auth) echo '{"loggedIn":true}'; exit 0 ;;
esac
exec "$ELECTRON_SMOKE_NODE" "$STUDIO_PERMISSION_AGENT" "$@"
`, { mode: 0o755 });
    const receipt = join(dir, "permission-received");
    desktop = await createDesktopWindow({ repo, dataDir, backendEnv: {
      ...backendEnv, STUDIO_PERMISSION_AGENT: decodeURIComponent(new URL("./fixtures/permission-agent.mjs", import.meta.url).pathname),
      STUDIO_PERMISSION_RESULT: receipt, STUDIO_PERMISSION_TASK: String(task),
      STUDIO_DEVIATION_DOCUMENT: flowstore ? "ADR-0002" : "SPEC-0001",
    }, show: false });
    const { window } = desktop;
    await visible(window, '!!document.querySelector(".studio-sidebar-team-dock [data-testid=status-backend]") && !document.querySelector(".graphite-launch-screen[inert]")', "agents pinned below the workspace menu after startup");
    await window.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(tour)}, JSON.stringify({ offered: true, seen: [] })); document.querySelectorAll('[role=dialog] button').forEach(button => { if (button.textContent === "Not now") button.click(); });`);
    await navigateWorkspace(window, "inbox");
    await enter(window, 'input[aria-label="Find decisions"]', `SPEC-0001 T${task}`);
    await visible(window, `(() => {
      const row = [...document.querySelectorAll(".studio-inbox-queue button")].find(button => button.getClientRects().length && button.textContent.trim().startsWith("T${task}"));
      if (!row) return false;
      row.click();
      return true;
    })()`, artifact);
    const openTaskSpec = async () => {
      await clickText(window, "Open SPEC");
      await visible(window, `document.activeElement?.id === "spec-task-focus" &&
        document.activeElement.textContent.includes(${JSON.stringify(taskTitle)}) &&
        document.querySelector('[data-tour="document"] h1')?.textContent === "SPEC-0001"`, "the SPEC focused on the selected task");
    };
    await openTaskSpec();
    await navigateWorkspace(window, "inbox");
    await enter(window, 'input[aria-label="Find decisions"]', `SPEC-0001 T${task}`);
    await visible(window, `(() => {
      const row = [...document.querySelectorAll(".studio-inbox-queue button")].find(button => button.getClientRects().length && button.textContent.trim().startsWith("T${task}"));
      if (!row) return false;
      row.click();
      return true;
    })()`, artifact);
    await visible(window, `(() => {
      const radio = document.querySelector('input[aria-label="Backend bot"]');
      if (!radio) return false;
      radio.click();
      return true;
    })()`, "Backend selected for the task");
    await clickText(window, "Confirm assignment");
    await navigateWorkspace(window, "board");
    await clickText(window, "Go to task");
    await visible(window, `(() => {
      const button = document.querySelector(${JSON.stringify(taskCard + ' [data-start-task]')});
      if (!button || button.disabled || document.activeElement !== button) return false;
      button.click();
      return true;
    })()`, "Next step focuses Start implementation for the selected task");
    await visible(window, `document.querySelector("[data-execution-role=backend] h1")?.textContent === ${JSON.stringify(artifact)}`, "the selected execution");
    const governing = flowstore ? "ADR-0002" : "SPEC-0001";
    await clickText(window, "Open the inbox");
    await visible(window, `document.querySelector(".studio-inbox-detail")?.innerText.includes(${JSON.stringify(governing + " conflict")}) &&
      !document.querySelector("[data-request-id]")`, "the ADR/SPEC deviation in the Inbox after local edits without permission");
    await visible(window, `(() => {
      const option = [...document.querySelectorAll(".studio-inbox-detail label")].find(label => label.textContent.includes("Keep the approved plan"));
      if (!option) return false;
      option.click();
      return true;
    })()`, "the PO's response to the deviation");
    await clickText(window, "Send answer");
    await navigateWorkspace(window, "board");
    await visible(window, `!![...document.querySelectorAll('[data-testid="next-step"] button')].find(b => b.textContent.trim() === "Review a permission")`, "the shell permission shortcut on Team board");

    const detail = 'document.querySelector("[data-request-id]")';
    const requestId = async () => {
      await visible(window, `${detail}?.querySelector("pre")?.textContent === "pnpm build" &&
        document.querySelector(".studio-inbox-detail")?.innerText.includes(${JSON.stringify(artifact)})`, "the complete command and its ticket in the Inbox");
      return window.webContents.executeJavaScript(`${detail}.dataset.requestId`);
    };
    await visible(window, `(() => {
      const button = [...document.querySelectorAll('[data-testid="next-step"] button')].find(b => b.textContent.trim() === "Review a permission");
      if (!button) return false;
      button.click();
      return true;
    })()`, "review the permission from Team board");
    const boardRequest = await requestId();

    await navigateWorkspace(window, "operations");
    await visible(window, `(() => {
      const button = [...document.querySelectorAll(".ops-pending button")].find(b => b.textContent.trim() === "Review a permission");
      if (!button) return false;
      button.click();
      return true;
    })()`, "review the permission directly from Operations room");
    assert.equal(await requestId(), boardRequest);

    await navigateWorkspace(window, "board");
    await visible(window, `(() => {
      const button = [...document.querySelectorAll('[data-testid^="toast-approval:"] button')].find(b => b.textContent.trim() === "Review a permission");
      if (!button) return false;
      button.click();
      return true;
    })()`, "review the same permission from the toast");
    assert.equal(await requestId(), boardRequest);
    await assert.rejects(readFile(receipt, "utf8"), { code: "ENOENT" });
    await clickText(window, "Approve");
    const verifyExecution = () => visible(window, `document.querySelector('[data-execution-session="permission-flow-t${task}"] h1')?.textContent === ${JSON.stringify(artifact)} &&
      document.querySelector('[aria-label="Execution log"]')?.innerText.includes("Fixture build completed after the permission was granted.")`, "the selected execution and its recorded output");
    await verifyExecution();
    const worktree = await readFile(receipt, "utf8");
    assert.ok(worktree.endsWith(`worktrees/backend-SPEC-0001-t${task}`));
    await openTaskSpec();
    await navigateWorkspace(window, "board");
    await visible(window, `(() => {
      const button = [...(document.querySelector(${JSON.stringify(taskCard)})?.querySelectorAll("button") ?? [])].find(button => button.textContent.trim() === "View execution");
      if (!button) return false;
      button.click();
      return true;
    })()`, "View execution on the task card");
    await verifyExecution();
    await navigateWorkspace(window, "board");
    await visible(window, `!!document.querySelector('[data-testid="notice-bell"]')`, "notification bell");
    await window.webContents.executeJavaScript(`document.querySelector('[data-testid="notice-bell"]').click()`);
    await clickText(window, "All");
    await visible(window, `(() => {
      const row = [...document.querySelectorAll("[data-notice-id]")].find(item => item.dataset.noticeId.endsWith(${JSON.stringify(":" + boardRequest)}));
      if (!row?.innerText.includes("Permission answered")) return false;
      row.querySelector("button").click();
      return true;
    })()`, "the answered permission in notifications");
    await visible(window, 'document.querySelector(".studio-inbox-detail [role=status]")?.textContent === "Permission answered" && !document.querySelector("[data-request-id]")', "the closed request without approval buttons");
    await clickText(window, "Back to execution");
    await verifyExecution();
    await clickText(window, "Review changes");
    const openChangedFile = (name) => visible(window, `(() => {
      const button = [...document.querySelectorAll('[aria-label="Changed files"] button')]
        .find(item => item.textContent.startsWith(${JSON.stringify(name)}));
      if (!button) return false;
      button.click();
      return true;
    })()`, name);
    await openChangedFile("next.config.ts");
    await visible(window, `document.querySelector('[aria-label="Branch changes"]')?.innerText.includes("bot/backend/SPEC-0001-t${task}") &&
      document.querySelector('[aria-label="Changed files"]')?.innerText.includes("next.config.ts") &&
      document.querySelector('[aria-label="File diff"]')?.innerText.includes("+export default { reactStrictMode: true }")`, "the recorded branch and highlighted diff of its first file");
    await openChangedFile("package.json");
    await visible(window, `document.querySelector('[aria-label="File diff"]')?.innerText.includes('+"name"') ||
      document.querySelector('[aria-label="File diff"]')?.innerText.includes('"name": "fixture-api"')`, "the complete diff of the second file");
    assert.equal(execFileSync("git", ["-C", repo, "status", "--porcelain", "--", "apps"], { encoding: "utf8" }), "");
    assert.match(execFileSync("git", ["-C", worktree, "log", "-1", "--format=%s"], { encoding: "utf8" }), /Implement fixture task/);
    console.log(`Electron: ${artifact} edited two files inside its worktree without prompts, escalated ${governing}, and exposed both diffs on the recorded branch.`);
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function verifyArchitecture(window, repo) {
  const seed = await stageArchitectureRepo(repo);
  await navigateWorkspace(window, "board");
  await visible(window, `(() => {
    const card = document.querySelector('[data-testid="card-SPEC-0002"]');
    if (!card) return false;
    card.click();
    return true;
  })()`, "the NestJS feature SPEC");
  await clickText(window, "View architecture");
  await visible(window, '!!document.querySelector("[data-testid=architecture-diagram] svg")', "the layered dependency diagram");
  const selected = await window.webContents.executeJavaScript('document.querySelector(".studio-architecture-detail").innerText');
  assert.match(selected, /a refund above the approval threshold/);
  assert.match(selected, /Linked tasks: T2/);
  const inspector = await window.webContents.executeJavaScript('document.querySelector(".studio-architecture-inspector").innerText');
  assert.match(inspector, /src\/refunds\/infrastructure\/refund-store.ts/);
  assert.match(inspector, /R-0003-1/);
  const preview = await invoke(window, "architecture_preview", { id: "SPEC-0002" });
  assert.equal(preview.current.edges.length, 2);
  assert.equal(preview.proposed.edges.filter((edge) => edge.conflicts.length).length, 1);
  await clickText(window, "Current");
  await visible(window, 'document.querySelectorAll(".studio-architecture-node").length === 3', "the observed dependency graph");
  await clickText(window, "Proposed");
  await visible(window, '!!document.querySelector(".studio-architecture-mermaid summary")', "the Mermaid panel");
  await window.webContents.executeJavaScript('document.querySelector(".studio-architecture-mermaid summary").click()');
  const mermaid = 'document.querySelector("[data-testid=architecture-mermaid] svg")';
  await visible(window, `${mermaid}?.innerHTML.includes("#fffefa")`, "the light Mermaid diagram");
  await selectTheme(window, "dark");
  await visible(window, `${mermaid}?.innerHTML.includes("#1d1d1a")`, "the redrawn dark Mermaid diagram");
  await selectTheme(window, "light");
  await visible(window, `${mermaid}?.innerHTML.includes("#fffefa")`, "the restored light Mermaid diagram");
  await window.webContents.executeJavaScript('document.querySelector(".studio-architecture-mermaid summary").click()');
  await clickText(window, "Attach diagrams to spec");
  await visible(window, 'document.body.innerText.includes("Current and proposed diagrams saved to the SPEC.")', "the attached diagrams confirmation");
  const spec = await readFile(seed.spec, "utf8");
  assert.equal(spec.split("```mermaid").length - 1, 2);
  assert.match(spec, /R-0003-1/);
  assert.equal(await readFile(seed.source, "utf8"), seed.sourceText);
  await assert.rejects(readFile(seed.proposed), { code: "ENOENT" });
  await clickText(window, "Review conflict");
  await clickText(window, "Open ADR-0003");
  await visible(window, 'document.querySelector("[data-tour=document]")?.innerText.includes("Keep the application boundary")', "the accepted boundary ADR");
  await visible(window, 'document.querySelector("[data-tour=document]")?.innerText.includes("conclave check ADR-0003")', "native Verify for the architecture rule");
  await clickText(window, "Back to architecture");
  await visible(window, 'document.querySelector(".studio-architecture-inspector")?.innerText.includes("Linked tasks: T2")', "the restored acceptance criterion");
  await verifyRepositoryAnalysis(window, seed);
  await verifyArchitectureReview(window, seed, spec);
  await verifyInvalidDeclaration(window, seed, spec);
  console.log("Electron: SPEC scenario → T2 → Mermaid diagram → ADR-0003, with repository evidence, invalid declaration recovery, SPEC changes requested and a separate ADR proposal.");
}

async function verifyRepositoryAnalysis(window, seed) {
  await clickText(window, "Repository architecture");
  const marker = 'document.querySelector("[data-testid=repository-analysis]")';
  await visible(window, `${marker}?.innerText.includes("NestJS · TypeScript")`, "repository analysis");
  const evidence = await window.webContents.executeJavaScript(`${marker}.innerText`);
  assert.match(evidence, /@nestjs\/core in dependencies/);
  assert.match(evidence, /tsconfig\.json.*strict mode/s);
  assert.match(evidence, /\.\.\/application\/approve-refund/);
  assert.match(evidence, /ADR-0003.*R-0003-1/s);
  await writeFile(seed.source, seed.sourceText + "import '../domain/not-present';\n");
  await clickText(window, "Analyze again");
  await visible(window, `${marker}.innerText.includes("1 reference")`, "a refreshed unresolved import");
  await writeFile(seed.source, seed.sourceText);
  await clickText(window, "Analyze again");
  await visible(window, `${marker}.innerText.includes("0 references")`, "complete analysis after restoring source");
  await clickText(window, "Open preview");
  await visible(window, 'document.querySelector(".studio-architecture-inspector")?.innerText.includes("Linked tasks: T2")', "the preserved scenario after analysis");
}

async function verifyInvalidDeclaration(window, seed, spec) {
  await clickText(window, "Open SPEC-0002");
  await writeFile(seed.spec, spec.replace("  T2:", "  T9:"));
  await clickText(window, "Architecture preview");
  const marker = 'document.querySelector("[data-testid=invalid-architecture-declaration]")';
  await visible(window, `${marker}?.innerText.includes("T9 does not exist")`, "the dedicated invalid declaration state");
  assert.equal(await window.webContents.executeJavaScript(`${marker}.querySelector(".studio-invalid-mode button").disabled`), true);
  assert.equal(await window.webContents.executeJavaScript(`${marker}.querySelectorAll(".studio-architecture-node").length`), 3);
  assert.match(await window.webContents.executeJavaScript(`${marker}.querySelector("pre [data-highlight=true]").textContent`), /T9:/);
  await clickText(window, "Go to Architecture changes");
  await visible(window, 'document.activeElement?.id === "h-architecture-changes" && document.querySelector("[data-tour=document] pre")?.innerText.includes("T9:")',
    "focus on the current SPEC declaration");
  await clickText(window, "Architecture preview");
  await visible(window, `!!${marker}`, "the invalid preview reopened");
  await writeFile(seed.spec, spec);
  await clickText(window, "Check declaration again");
  await visible(window, '!!document.querySelector("[role=tab][aria-selected=true]") && document.body.innerText.includes("Proposed · declared in SPEC-0002")',
    "the proposed diagram after correcting the SPEC");
  assert.equal(await readFile(seed.source, "utf8"), seed.sourceText);
}

async function verifyArchitectureReview(window, seed, spec) {
  const originalAdr = await readFile(seed.adr, "utf8");
  const target = { spec: "SPEC-0002", from: "src/refunds/application/approve-refund.ts",
    to: "src/refunds/infrastructure/refund-store.ts", adr: "ADR-0003", rule: "R-0003-1" };
  await clickText(window, "Review conflict");
  await visible(window, 'document.querySelector("[data-testid=architecture-review] button[type=submit]").disabled', "an empty note blocking the request");
  await clickText(window, "Start a revision proposal");
  await visible(window, 'document.querySelector("[data-tour=document]")?.innerText.includes("Review ADR-0003 (R-0003-1)")', "the new ADR proposal");
  const proposal = await invoke(window, "document_view", { id: "ADR-0004" });
  assert.equal(proposal.status, "proposed");
  assert.match(proposal.source, /supersedes: \["ADR-0003"\]/);
  assert.match(proposal.source, /specs: \["SPEC-0002"\]/);
  assert.match(proposal.source, /SPEC-0002 · T2 · ADR-0003 \/ R-0003-1/);
  assert.equal(await invoke(window, "architecture_propose_revision", { target }), "ADR-0004");
  await assert.rejects(invoke(window, "architecture_propose_revision", { target: { ...target, rule: "R-0003-9" } }), /proposed conflict changed/);
  const preview = await invoke(window, "architecture_preview", { id: "SPEC-0002" });
  assert.equal(preview.proposed.edges.find(({ from, to }) => from === target.from && to === target.to).conflicts[0].adr, "ADR-0003");

  await clickText(window, "Back to architecture");
  await clickText(window, "Review conflict");
  await enter(window, "[data-testid=architecture-review] textarea", "Define an Application port for the refund store.");
  await clickText(window, "Send request");
  await visible(window, 'document.querySelector("[data-testid=architecture-review] [role=status]")?.innerText.includes("Change request sent")', "the request confirmation");
  const handoffs = (await readFile(seed.log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const request = handoffs.findLast(({ type, artifact }) => type === "handoff" && artifact === "SPEC-0002");
  assert.equal(request.from, "po");
  assert.equal(request.to, "tech_lead");
  assert.match(request.note, /Define an Application port/);
  assert.match(request.note, /T2 · ADR-0003 \/ R-0003-1/);
  assert.ok(request.note.includes(target.from) && request.note.includes(target.to));
  assert.equal(await readFile(seed.spec, "utf8"), spec);
  assert.equal(await readFile(seed.adr, "utf8"), originalAdr);
  assert.equal(await readFile(seed.source, "utf8"), seed.sourceText);
  await assert.rejects(readFile(seed.proposed), { code: "ENOENT" });
}

async function verifySlop(window, repo) {
  await navigateWorkspace(window, "slop");
  await visible(window, 'document.querySelector("[data-testid=slop-screen]")?.innerText.includes("SlopLens setup")', "the missing SlopLens state");
  const binary = process.env.ELECTRON_SLOPLENS_TEST_BIN;
  if (!binary) return;

  await symlink(binary, join(repo, "..", "bin", "sloplens"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture author", "-c", "user.email=fixture@example.com", ...args], { cwd: repo });
  git("symbolic-ref", "HEAD", "refs/heads/main");
  const source = join(repo, "checkout.ts");
  const clean = "export const amount: number = 12;\n";
  const dirty = clean + "export const unchecked = amount as any;\n";
  await writeFile(join(repo, ".sloplens.json"), '{"max_score":25,"fail_on":"error"}');
  await writeFile(source, clean);
  git("add", "checkout.ts");
  git("commit", "-qm", "Start checkout");
  git("switch", "-qc", "feat/checkout");
  await writeFile(source, dirty);
  git("add", "checkout.ts");
  git("commit", "-qm", "Add unchecked amount");

  await clickText(window, "Check again");
  await clickText(window, "Run SlopLens");
  await visible(window, 'document.querySelector("[data-testid=slop-score]")?.textContent && document.querySelector("[data-testid=slop-screen]").innerText.includes("Failing")', "a finished scan with findings");
  await visible(window, 'document.querySelector("[data-testid=slop-inspector]")?.innerText.includes("checkout.ts:2")', "the finding location");
  await visible(window, 'document.querySelector(".studio-slop-source")?.innerText.includes("export const unchecked")', "the source excerpt");
  assert.match(await window.webContents.executeJavaScript('document.querySelector("[data-testid=slop-inspector]").innerText'), /SL020.*Fixture author/s);
  await clickText(window, "Fix with a bot");
  await visible(window, 'document.querySelector(".studio-slop-draft textarea")?.value.includes("checkout.ts:2")', "the editable bot prompt");

  const originalDialog = dialog.showMessageBox;
  const readGuidance = () => readFile(join(repo, "CLAUDE.md"), "utf8");
  try {
    dialog.showMessageBox = async (_window, options) => {
      assert.match(options.message, /SL020.*CLAUDE.md/);
      return { response: 1 };
    };
    assert.equal(await invoke(window, "slop_add_guidance", { rule: "SL020" }), null);
    await assert.rejects(readGuidance(), { code: "ENOENT" });
    dialog.showMessageBox = async () => ({ response: 0 });
    await clickText(window, "Add to CLAUDE.md");
    await visible(window, 'document.querySelector("[data-testid=slop-inspector]").innerText.includes("Guidance saved in CLAUDE.md")', "saved guidance");
    assert.equal(await invoke(window, "slop_add_guidance", { rule: "SL020" }), "CLAUDE.md");
    assert.equal((await readGuidance()).match(/SlopLens SL020/g)?.length, 1);
  } finally {
    dialog.showMessageBox = originalDialog;
  }

  await clickText(window, "Last 30 days");
  await visible(window, 'document.querySelector(".studio-slop-chart svg circle") !== null', "persisted scan history");
  assert.equal((await invoke(window, "slop_status")).history[0].scope, "branch");
  assert.equal(await readFile(source, "utf8"), dirty);
  console.log("Electron: AI Slop ran the real CLI, showed the score, Git author and source, drafted a bot request, and saved guidance after confirmation.");
}

async function chooseSecurityReport(window, report) {
  const encoded = JSON.stringify(JSON.stringify(report));
  await window.webContents.executeJavaScript(`(() => {
    const field = document.querySelector('[data-testid=security-screen] input[type=file]');
    const data = new DataTransfer();
    data.items.add(new File([${encoded}], "report.json", { type: "application/json" }));
    field.files = data.files;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
}

async function verifySecurity(window, repo) {
  await writeFile(join(repo, "THREAT-MODEL.md"), "# Threat model: Checkout\n\n## Assets\n- Refund ledger\n");
  await navigateWorkspace(window, "security");
  const screen = "[data-testid=security-screen]";
  const inspector = "[data-testid=security-inspector]";
  await visible(window, `document.querySelector(${JSON.stringify(screen)})?.innerText.includes("Select final.json")`, "the empty audit state");
  const primary = { id: "F-1234567890", title: "Refund approval control missing", severity: "high",
    confidence: "high", file: "src/refunds/application/approve-refund.ts", line: 12,
    missing_control: "Require a team lead decision before releasing a refund.",
    impact: "Refunds may be released before review.", fix: "Check for an approved decision before changing the refund state.",
    check: { verdict: "confirmed" }, path: "Raw report field omitted by the review adapter" };
  const full = { version: 1, model: "fixture-reviewer", steps: { unit: { total: 2 } },
    gaps: ["One unit was skipped"], findings: [primary, { ...primary, id: "F-0000000001",
      title: "Review retention safeguards", severity: "low", check: { verdict: "unclear" } }] };
  await chooseSecurityReport(window, full);
  await visible(window, `document.querySelector(${JSON.stringify(inspector)})?.innerText.includes("Refund approval control missing")`, "the imported high finding");
  const detail = await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(inspector)}).innerText`);
  assert.match(detail, /Confirmed.*Require a team lead decision/s);
  assert.doesNotMatch(detail, /Raw report field/);
  await clickText(window, "Prepare remediation");
  await visible(window, 'document.querySelector(".studio-slop-draft textarea")?.value.includes("Check for an approved decision")', "the defensive handoff draft");

  await chooseSecurityReport(window, { findings: [] });
  await visible(window, 'document.querySelector("[data-testid=security-screen] [role=alert]")?.innerText.includes("final.json")', "a malformed report rejection");
  assert.equal((await invoke(window, "security_workspace")).full.findings.length, 2);

  await clickText(window, "This branch");
  await chooseSecurityReport(window, { summary: { gate: { fail_on: "high" }, coverage: { complete: false } },
    findings: [{ ...primary, check: null, title: "Check the branch approval control" }] });
  await visible(window, `document.querySelector(${JSON.stringify(inspector)})?.innerText.includes("Unchecked")`, "a branch finding without a second check");
  await visible(window, 'document.querySelector(".studio-security-context")?.innerText.includes("Partial coverage")', "the branch coverage status");
  await clickText(window, "Threat model");
  await visible(window, 'document.querySelector(".studio-security-threat")?.innerText.includes("Refund ledger")', "the repository threat model");
  await navigateWorkspace(window, "board");
  await navigateWorkspace(window, "security");
  await visible(window, 'document.querySelector("[data-testid=security-inspector]")?.innerText.includes("Refund approval control missing")', "the persisted full audit");
  console.log("Electron: imported Cloudflare full and branch reports, preserved verdicts, loaded the threat model and prepared a remediation draft.");
}

async function verifyLocalStartup() {
  const dir = await mkdtemp(join("/tmp", "cs-start-"));
  const original = dialog.showOpenDialog;
  let desktop;
  let inspectShow;
  try {
    const { repo, dataDir, backendEnv } = await fixture(dir);
    await rm(join(dataDir, "onboarding-done"));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [repo] });
    const shown = new Promise((resolve, reject) => {
      inspectShow = (_event, window) => {
        assert.equal(window.isVisible(), false);
        window.once("show", () => {
          window.webContents.executeJavaScript(
            '({ theme: document.documentElement.dataset.theme, background: getComputedStyle(document.querySelector(".graphite-splash")).backgroundColor })',
          ).then(resolve, reject);
        });
      };
      app.once("browser-window-created", inspectShow);
    });
    desktop = await createDesktopWindow({ dataDir, backendEnv });
    const { window } = desktop;
    const firstPaint = await shown;
    assert.ok(["dark", "light"].includes(firstPaint.theme));
    assert.equal(firstPaint.background, firstPaint.theme === "dark" ? "rgb(21, 21, 19)" : "rgb(246, 244, 239)");
    const reducedMotion = await window.webContents.executeJavaScript('matchMedia("(prefers-reduced-motion: reduce)").matches');
    if (!reducedMotion) {
      await visible(window, `(() => {
        const splash = document.querySelector(".graphite-splash-leave");
        const incoming = document.querySelector(".graphite-launch-screen");
        if (!splash || !incoming?.inert) return false;
        return getComputedStyle(splash).opacity === "1"
          && getComputedStyle(incoming).opacity === "0"
          && getComputedStyle(incoming).visibility === "hidden";
      })()`, "the central fade on an opaque splash with Welcome still hidden");
    }
    await visible(window, `(() => {
      const incoming = document.querySelector(".graphite-launch-screen");
      return incoming && !incoming.inert && !document.querySelector(".graphite-splash")
        && getComputedStyle(incoming).opacity === "1";
    })()`, "Welcome fully visible after its own fade");
    await visible(window, 'document.querySelector(".graphite-welcome .graphite-primary")?.textContent.includes("Continue locally") && !document.querySelector(".graphite-splash, .intro")', "the unobstructed local action");
    assert.deepEqual((await invoke(window, "studio_account_status")).providers, []);
    assert.equal(await window.webContents.executeJavaScript(`[...document.querySelectorAll(".graphite-welcome-actions button")].some(button => button.textContent.includes("Sign in to Studio"))`), false);
    await verifyLegalDocument(window, "Privacy", "Retention and deletion");
    await verifyLegalDocument(window, "Terms of use", "Software license");
    await clickText(window, "Continue locally");
    await clickText(window, "Continue");
    for (let page = 0; page < 3; page++) await clickText(window, "Next");
    await clickText(window, "Choose folder…");
    await until(async () => await invoke(window, "repo_path") === repo, "a real Git checkout from local onboarding");
    await until(async () => (await invoke(window, "onboarding_state")).done, "completed local onboarding");
    await assert.rejects(readFile(join(dataDir, "studio-identity.json")), { code: "ENOENT" });
    console.log("Electron: the native window first appeared with Graphite, and local onboarding opened a real Git repository without creating a Studio identity.");
  } finally {
    if (inspectShow) app.removeListener("browser-window-created", inspectShow);
    dialog.showOpenDialog = original;
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function verifyStudioSignIn() {
  const dir = await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "cs-auth-"));
  let desktop;
  try {
    const { dataDir, backendEnv } = await fixture(dir);
    await rm(join(dataDir, "onboarding-done"));
    const path = join(dir, "bin");
    const fixturePath = decodeURIComponent(new URL("./fixtures/studio-account.mjs", import.meta.url).pathname);
    await Promise.all(["curl", "open"].map((name) => writeFile(join(path, name),
      `#!/bin/sh\nexec "$ELECTRON_SMOKE_NODE" "$CONCLAVE_ACCOUNT_FIXTURE" ${name} "$@"\n`, { mode: 0o755 })));
    desktop = await createDesktopWindow({ dataDir, show: false, backendEnv: {
      ...backendEnv,
      CONCLAVE_ACCOUNT_FIXTURE: fixturePath,
      CONCLAVE_ACCOUNT_FIXTURE_STATE: dir,
      CONCLAVE_GITHUB_ISSUER: "https://github.studio-auth.example",
      CONCLAVE_GITHUB_CLIENT_ID: "github-desktop",
      CONCLAVE_GOOGLE_ISSUER: "https://google.studio-auth.example",
      CONCLAVE_GOOGLE_CLIENT_ID: "google-desktop",
    } });
    const { window } = desktop;
    await visible(window, 'document.querySelectorAll(".graphite-splash .studio-logo-seat").length === 7', "the seven Pencil logo paths in the splash");
    await visible(window, 'document.querySelectorAll(".graphite-splash-team .studio-avatar").length === 7 && !document.querySelector(".intro")', "the team joining the single Graphite entrance");
    await visible(window, '!document.querySelector(".graphite-splash, .intro") && !!document.querySelector(".graphite-welcome .studio-logo")', "the first-launch welcome");
    await selectTheme(window, "light");
    assert.equal(await window.webContents.executeJavaScript(
      'getComputedStyle(document.querySelector(".graphite-titlebar")).backgroundColor',
    ), "rgb(251, 250, 247)");
    await verifyWelcomeLanguages(window);
    console.log("Electron: Welcome switched English → Español → English and showed the new language after each reload.");
    await clickText(window, "Continue locally");
    await visible(window, '!!document.querySelector("[data-testid=runtime-claude]")', "runtime setup directly from local mode");
    await clickText(window, "Back");
    await visible(window, '!!document.querySelector(".graphite-welcome")', "local mode returning to Welcome");
    await clickText(window, "Sign in to Studio");
    await verifyLegalDocument(window, "Terms of use", "Software license");
    assert.equal(await window.webContents.executeJavaScript("document.documentElement.dataset.theme"), "light");
    await clickText(window, "Continue with Google");
    await visible(window, 'document.querySelector("[data-testid=studio-account-challenge]")?.innerText.includes("ABCD-EFGH")', "the Google device code");
    await writeFile(join(dir, "attempt.txt"), "denied");
    await visible(window, 'document.querySelector("[data-testid=studio-sign-in] [role=alert]")?.innerText.includes("declined")', "the denied sign-in state");
    await clickText(window, "Continue with Google");
    await visible(window, '!!document.querySelector("[data-testid=studio-account-challenge]")', "the retried Google challenge");
    await writeFile(join(dir, "attempt.txt"), "approved");
    await visible(window, 'document.querySelector("[data-testid=studio-sign-in]")?.innerText.includes("Linked as Fixture Product Owner")', "the linked Google identity");
    assert.equal((await invoke(window, "studio_account_status")).identity.provider, "google");
    await clickText(window, "Continue with GitHub");
    await visible(window, 'document.querySelector("[data-testid=studio-account-challenge]")?.innerText.includes("ABCD-EFGH")', "the GitHub device code");
    await until(async () => {
      try { return (await readFile(join(dir, "polled.txt"), "utf8")) === "pending"; }
      catch (error) { if (error.code === "ENOENT") return false; throw error; }
    }, "a pending token poll");
    assert.match(await readFile(join(dir, "browser.txt"), "utf8"), /^https:\/\/github\.studio-auth\.example\/activate/);
    await writeFile(join(dir, "attempt.txt"), "approved");
    await until(async () => (await invoke(window, "studio_account_status")).identity?.provider === "github", "the linked GitHub identity");
    const identity = await readFile(join(dataDir, "studio-identity.json"), "utf8");
    assert.equal(JSON.parse(identity).provider, "github");
    assert.doesNotMatch(identity, /private-fixture/);
    await clickText(window, "Continue to runtimes");
    await visible(window, '!!document.querySelector("[data-testid=runtime-claude]")', "runtime setup after Studio sign-in");
    console.log("Electron: Studio sign-in opened the browser, handled denial and approval, saved the profile and continued to runtimes.");
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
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
    await selectTheme(window, "light");
    await verifyBoard(window, file);
    await verifyGraphiteMenu(window);
    await mkdir(join(options.repo, "src"));
    await writeFile(join(options.repo, "src", "example.rs"), "fn main() {}\n");
    await writeFile(join(options.repo, "logo.bin"), Buffer.from([0, 7]));
    await writeFile(join(options.repo, "vanishing.txt"), "deleted while the explorer is open");
    await writeFile(join(dir, "bin", "open"), '#!/bin/sh\ntest "$1" = -R || exit 1\nprintf "%s" "$2" > "$HOME/reveal.log"\n', { mode: 0o755 });
    await verifyFileExplorer(window, options.repo, file);
    await verifyHelpAndSettings(window, options.repo);
    await verifyScreens(window);
    console.log("Electron: document detail, library, inbox, handoffs, team and requirements opened.");
    await verifyApproval(window, file);
    console.log("Electron: cancel and accept returned through the native dialog boundary.");
    await verifyBot(window);
    console.log("Electron: the Rust bot event stream reached the UI and was saved to history.");
    await verifyOperationsRoom(window, options.repo);
    await verifySlop(window, options.repo);
    await verifySecurity(window, options.repo);
    await verifyArchitecture(window, options.repo);
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

function navigateWorkspace(window, screen) {
  return visible(window, `(() => {
    const navigation = document.querySelector(".studio-sidebar-navigation");
    if (!navigation) {
      document.querySelector('[aria-label="Show sidebar"]')?.click();
      return false;
    }
    const destination = navigation.querySelector('[data-screen="${screen}"]');
    if (!destination) return false;
    const folded = [...navigation.querySelectorAll(".studio-sidebar-group-items[hidden]")].find(group => group.contains(destination));
    if (folded) {
      folded.previousElementSibling.click();
      return false;
    }
    destination.click();
    return true;
  })()`, `the ${screen} navigation item`);
}

function clickText(window, label) {
  return visible(window, `(() => {
    const button = Array.from(document.querySelectorAll("button"))
      .find((item) => !item.disabled && item.textContent.trim() === ${JSON.stringify(label)});
    if (!button) return false;
    button.click();
    return true;
  })()`, `the ${label} action`);
}

function enter(window, selector, value) {
  return visible(window, `(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    if (!field) return false;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`, selector);
}

async function selectAnswer(window, question, label) {
  await visible(window, `(() => {
    const group = Array.from(document.querySelectorAll('[role="radiogroup"]'))
      .find((item) => item.getAttribute("aria-label") === ${JSON.stringify(question)});
    const option = Array.from(group?.querySelectorAll("label") ?? [])
      .find((item) => item.querySelector("span").textContent.trim().startsWith(${JSON.stringify(label)}));
    if (!option) return false;
    option.querySelector("input").click();
    return true;
  })()`, question);
}

async function answer(window, question, label) {
  await selectAnswer(window, question, label);
  await clickText(window, "Send answer");
}

async function verifyRoadmap(window, repo) {
  await clickText(window, "Open roadmap");
  await visible(window, 'document.querySelector("[data-tour=roadmap]")?.innerText.includes("Launch workflow")', "the sprint theme from scrum.md");
  await visible(window, 'document.querySelector(".studio-plan-followup")?.innerText.includes("Execute approved refunds automatically")', "the after-launch scope from the manifesto");
  await visible(window, `(() => {
    const epic = Array.from(document.querySelectorAll("button.studio-roadmap-epic"))
      .find((item) => item.textContent.includes("EP-1"));
    if (!epic) return false;
    epic.click();
    return true;
  })()`, "the first epic");
  await visible(window, 'document.querySelector(".studio-roadmap-inspector")?.innerText.includes("Give support agents a clear way")', "the epic goal from scrum.md");
  await clickText(window, "Open sprints");
  await visible(window, 'document.querySelector("[data-tour=sprints]")?.innerText.includes("No sprints yet")', "the empty delivery view after Discovery");

  const specPath = join(repo, "docs", "specs", "SPEC-0001-refunds.md");
  const sprintPath = join(repo, "docs", "sprints", "SPRINT-0001-intake.md");
  await Promise.all([mkdir(join(repo, "docs", "specs"), { recursive: true }), mkdir(join(repo, "docs", "sprints"), { recursive: true })]);
  const sprintDoc = `---
kind: sprint
id: SPRINT-0001
status: active
start: 2026-12-07
end: 2026-12-18
capacity: 2
---
# SPRINT-0001: Refund intake

## Goal
Keep requests reviewable.

## Specs
| Spec | Est. | Owner |
| --- | --- | --- |
| SPEC-0001 | 2 | backend |

## Risks
None.
`;
  await Promise.all([
    writeFile(specPath, spec("Capture refund requests").replace("status: draft", "status: ready")),
    writeFile(sprintPath, sprintDoc),
  ]);
  await clickText(window, "Open roadmap");
  await clickText(window, "Open sprints");
  await visible(window, 'document.querySelector(".studio-sprint-overview")?.innerText.includes("Keep requests reviewable")', "the active sprint goal");
  await visible(window, 'document.querySelector(".studio-sprint-tasks")?.innerText.includes("SPEC-0001 · T1")', "the sprint task from the live board");
  const delivery = await window.webContents.executeJavaScript('document.querySelector(".studio-sprint-overview").innerText');
  assert.match(delivery, /2026-12-07 → 2026-12-18/);
  assert.match(delivery, /0\/1 tasks/);
  await clickText(window, "Open sprint");
  await visible(window, 'document.querySelector("[data-tour=document] table")?.innerText.includes("SPEC-0001")', "the sprint detail with its Markdown specs table");
  await clickText(window, "Back to sprints");
  await visible(window, 'document.querySelector("[data-tour=sprints]")?.innerText.includes("Refund intake")', "the selected sprint after returning to delivery");
  console.log("Electron: Discovery opened the Roadmap; a real sprint document and board task appeared in delivery.");
}

async function verifyDiscovery() {
  const dir = await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "cs-d-"));
  let desktop;
  try {
    const { dataDir, backendEnv } = await fixture(dir);
    await mkdir(join(dir, "Projects"));
    const repo = join(dir, "Projects", "refund-approvals");
    desktop = await createDesktopWindow({
      dataDir, backendEnv: { ...backendEnv, ELECTRON_DISCOVERY_PM: decodeURIComponent(discoveryFixture.pathname) }, show: false,
    });
    const { window } = desktop;
    await clickText(window, "New project");
    await visible(window, '!!document.querySelector(".studio-project-layout")', "the Graphite start page");
    await enter(window, '.studio-project-choice input[placeholder="vetbook"]', "refund-approvals");
    await clickText(window, "Create and start discovery");
    await enter(window, 'textarea.studio-discovery-idea', "Refund approvals for support teams");
    assert.equal(await invoke(window, "repo_path"), repo);
    assert.equal(execFileSync("git", ["-C", repo, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).trim(), "true");
    assert.match(await window.webContents.executeJavaScript("getComputedStyle(document.body).fontFamily"), /Poppins/);
    await clickText(window, "Internal tool");
    await clickText(window, "Start discovery");
    await clickText(window, "Start with Balanced");
    await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Looking at the market"', "research");
    await visible(window, 'Boolean(document.querySelector(".studio-discovery-questions [role=radiogroup]"))', "the first human question");
    await delay(350);
    const waiting = (await invoke(window, "discovery_availability")).budget.active_ms;
    await delay(1100);
    assert.equal((await invoke(window, "discovery_availability")).budget.active_ms, waiting);
    const question = "Who approves refunds above the limit?";
    assert.equal(await window.webContents.executeJavaScript('Boolean(document.querySelector("[data-tour=nav]"))'), false);
    await selectAnswer(window, question, "Team lead");
    await visible(window, 'document.querySelector(".studio-discovery-questions")?.innerText.includes("1 of 2 answered")', "the incomplete questionnaire");
    assert.equal(await window.webContents.executeJavaScript('[...document.querySelectorAll(".studio-discovery-questions button")].find(b => b.textContent.trim()==="Send answer").disabled'), true);
    const request = (await invoke(window, "bot_replay")).findLast(({ event }) => event.type === "question_asked").event.request_id;
    await assert.rejects(invoke(window, "answer_questions", { role: "pm", requestId: request, answers: { [question]: "Team lead" } }), /Answer every Discovery question/);
    await assert.rejects(invoke(window, "approve", { role: "pm", requestId: request, approve: false }), /Answer every Discovery question/);
    await clickText(window, "Workspace");
    await clickText(window, "Team board");
    await visible(window, '!!document.querySelector("[data-tour=nav]") && !document.querySelector(".studio-discovery")', "the Team board opened from Discovery");
    await clickText(window, "Back to Discovery");
    await visible(window, 'document.querySelector(".studio-discovery-questions")?.innerText.includes("1 of 2 answered")', "the saved answer after visiting the board");
    await clickText(window, "Documents");
    await visible(window, '!!document.querySelector("[data-tour=documents]")', "Documents opened from the wizard");
    await visible(window, `(() => { const toast = document.querySelector('[data-testid^="toast-question:"]'); if (!toast) return false; toast.click(); return true; })()`, "the PM notification");
    await visible(window, 'document.activeElement?.getAttribute("aria-label") === "Discovery questionnaire"', "focus returned to the questionnaire");
    await visible(window, 'document.querySelector(".studio-discovery-questions")?.innerText.includes("1 of 2 answered")', "the first answer after navigating back");
    assert.equal((await invoke(window, "discovery_availability")).budget.active_ms, waiting);
    await answer(window, "Where should approved refunds be recorded?", "Audit log");
    console.log("Electron: Discovery refused partial and skipped replies, kept the first answer across navigation, and resumed only after both answers.");
    await answer(window, "Approve discovery.md?", "Approve and continue");
    await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Review MVP manifesto"', "the MVP review step");
    assert.match(await window.webContents.executeJavaScript('document.querySelector(".studio-discovery-rail [aria-current=step]")?.textContent'), /MVP/);
    await answer(window, "Approve mvp-manifesto.md?", "Ask for changes");
    await visible(window, 'document.querySelector(".studio-discovery-preview")?.textContent.includes("Keep declined requests")', "the revised Markdown preview");
    for (const name of ["mvp-manifesto.md", "tech-stack.md", "model.md", "business-logic.md", "scrum.md"]) {
      await answer(window, `Approve ${name}?`, "Approve and continue");
    }
    await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Ready to plan"', "Ready to plan");
    await visible(window, `(() => {
      const summary = document.querySelector(".studio-discovery-summary")?.innerText;
      return summary?.includes("6 of 6") && summary.includes("IDEA-0001");
    })()`, "the completed Discovery summary");
    assert.match(await readFile(join(repo, "docs/product/discovery.md"), "utf8"), /Above the limit: Team lead/);
    assert.match(await readFile(join(repo, "docs/product/mvp-manifesto.md"), "utf8"), /Keep declined requests/);
    const progress = await invoke(window, "discovery_state");
    assert.equal(progress.phases.filter(({ written }) => written).length, 6);
    assert.equal(progress.epics, 2);
    assert.equal(progress.sprints, 1);
    assert.deepEqual(progress.proposed_adrs, ["ADR-0001"]);
    assert.equal(execFileSync("git", ["-C", repo, "remote"], { encoding: "utf8" }).trim(), "");
    assert.throws(() => execFileSync("git", ["-C", repo, "rev-parse", "--verify", "HEAD"], { stdio: "pipe" }));
    console.log("Electron: Graphite Discovery created a local repo, reviewed the six documents and reached Ready to plan.");
    await verifyRoadmap(window, repo);
  } finally {
    desktop?.window.destroy();
    await desktop?.backend.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function verifyDiscoveryRecovery() {
  for (const first of ["claude", "codex"]) {
    const dir = await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "cs-r-"));
    let desktop;
    try {
      const { dataDir, backendEnv } = await fixture(dir);
      await mkdir(join(dir, "Projects"));
      await writeFile(join(dir, "bin", "codex"), `#!/bin/sh
case "$1" in
  --version) echo "codex 1.0.0" ;;
  login) exit 0 ;;
  app-server) exec "$ELECTRON_SMOKE_NODE" "$ELECTRON_DISCOVERY_PM" "$@" ;;
esac
`, { mode: 0o755 });
      const reset = Math.floor(Date.now() / 1000) + 86400;
      const repo = join(dir, "Projects", "agent-recovery");
      desktop = await createDesktopWindow({
        dataDir, show: false,
        backendEnv: {
          ...backendEnv,
          ELECTRON_DISCOVERY_PM: decodeURIComponent(new URL("./fixtures/discovery-recovery.mjs", import.meta.url).pathname),
          ELECTRON_RECOVERY_FIRST: first,
          ELECTRON_RECOVERY_RESET: String(reset),
        },
      });
      const { window } = desktop;
      await clickText(window, "New project");
      await enter(window, '.studio-project-choice input[placeholder="vetbook"]', "agent-recovery");
      await clickText(window, "Create and start discovery");
      await enter(window, "textarea.studio-discovery-idea", "Preserve refunds across sessions");
      assert.equal(await invoke(window, "repo_path"), repo);
      if (first === "codex") {
        await invoke(window, "init_repo", { options: null });
        const defs = await invoke(window, "team_list");
        const pm = defs.find(({ role }) => role === "pm");
        await invoke(window, "team_save", { def: { ...pm, runtime: "codex", model: null } });
      }
      await clickText(window, "Internal tool");
      if (first === "codex") {
        // Exercise the pre-template Codex checkpoint from #104.
        await invoke(window, "discovery_start", { brief: { idea: "Preserve refunds across sessions", kind: "Internal tool", profile: "somewhat", lang: "en", inputs: [] }, template: null });
        await window.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify("conclave-studio-discovery:" + repo)}, "on")`);
        await window.webContents.reload();
      } else {
        await clickText(window, "Start discovery");
        await clickText(window, "Start with Balanced");
      }
      await answer(window, "Who approves the refund?", "Finance");
      await answer(window, "Approve discovery.md?", "Approve and continue");
      const firstName = first === "claude" ? "Claude Code" : "Codex";
      const nextName = first === "claude" ? "Codex" : "Claude Code";
      const firstLimit = first === "claude" ? "Weekly limit" : "5-hour limit";
      const checkpoint = join(repo, "docs/product/discovery.md");
      const original = await readFile(checkpoint, "utf8");
      const dialog = "[role=dialog].discovery-recovery-dialog";
      await visible(window, `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes(${JSON.stringify(firstName + " reached a usage limit")})`, "agent limit dialog");
      await visible(window, `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes(${JSON.stringify(firstLimit + " · resets")})`, "known reset in local time");
      const initial = await invoke(window, "discovery_availability");
      assert.equal(initial.agents.find(({ runtime }) => runtime === first).limits[0].resets_at_ms, reset * 1000);
      await clickText(window, "Close");
      await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Research paused"', "paused Discovery screen");
      assert.doesNotMatch(await window.webContents.executeJavaScript('document.querySelector(".studio-discovery-tracks").innerText'), /Researching/);
      await clickText(window, "View agent availability");
      await clickText(window, `Check ${nextName}`);
      await clickText(window, `Continue with ${nextName}`);
      await answer(window, "Approve mvp-manifesto.md?", "Approve and continue");
      assert.equal(await readFile(checkpoint, "utf8"), original);
      assert.match(await readFile(join(repo, "docs/product/mvp-manifesto.md"), "utf8"), /Decision from preserved brief: Finance/);
      if (first === "claude") {
        await visible(window, `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes("Both agents are paused")`, "both agents blocked");
        const both = await invoke(window, "discovery_availability");
        assert.deepEqual(both.agents.map(({ status }) => status), ["blocked", "blocked"]);
        assert.match(await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(dialog)}).innerText`), /5-hour limit · resets/);
        await assert.rejects(invoke(window, "discovery_resume", { runtime: "claude", brief: null }), /unavailable/);
        await assert.rejects(invoke(window, "discovery_resume", { runtime: "codex", brief: null }), /unavailable/);
        await window.webContents.reload();
        await visible(window, `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes("Both agents are paused")`, "blocked state restored on reload");
        console.log("Electron: Claude Code → Codex retained the brief, Markdown and decisions; both blocked show both resets and stay paused.");
      } else {
        for (const file of ["tech-stack.md", "model.md", "business-logic.md", "scrum.md"]) {
          await answer(window, `Approve ${file}?`, "Approve and continue");
        }
        await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Ready to plan"', "Discovery finished after switching to Claude");
        assert.equal((await invoke(window, "discovery_state")).phases.filter(({ written }) => written).length, 6);
        console.log("Electron: Codex → Claude Code used the saved brief and approvals, kept the original Markdown, and reached Ready to plan.");
      }
    } finally {
      desktop?.window.destroy();
      await desktop?.backend.close();
      await rm(dir, { recursive: true, force: true });
    }
  }
}

async function verifyDiscoveryBudget() {
  for (const mode of ["time", "tokens"]) {
    const dir = await mkdtemp(join("/tmp", "cs-budget-"));
    let desktop;
    try {
      const { dataDir, backendEnv } = await fixture(dir);
      await mkdir(join(dir, "Projects"));
      const repo = join(dir, "Projects", "budget-discovery");
      desktop = await createDesktopWindow({
        dataDir, show: false, backendEnv: {
          ...backendEnv, ELECTRON_BUDGET_TEST: mode,
          ELECTRON_DISCOVERY_PM: decodeURIComponent(new URL("./fixtures/discovery-budget.mjs", import.meta.url).pathname),
        },
      });
      const { window } = desktop;
      await clickText(window, "New project");
      await enter(window, '.studio-project-choice input[placeholder="vetbook"]', "budget-discovery");
      await clickText(window, "Create and start discovery");
      await enter(window, "textarea.studio-discovery-idea", "Budgeted Discovery");
      await clickText(window, "Start discovery");
      await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Choose how your team works"', "the model wizard");
      if (mode === "time") {
        const stateDir = join(repo, ".conclave/studio");
        await mkdir(stateDir, { recursive: true });
        const agent = { windows: {}, observed_at: null, failure: null };
        await writeFile(join(stateDir, "discovery.json"), JSON.stringify({
          brief: null, runtime: "claude", paused: null, claude: agent, codex: agent, answers: {},
          budget: { active_ms: 1_798_800, limit_ms: 1_800_000, tokens: 0, cached: 0, reported: false, hold: null },
        }));
        await clickText(window, "Start with Balanced");
      } else {
        await visible(window, `(() => {
          const choice = document.querySelector('input[name="discovery-template"][value="max_quality"]');
          if (!choice) return false;
          choice.click();
          return true;
        })()`, "Maximum quality");
        await clickText(window, "Start with Maximum quality");
        await visible(window, 'document.querySelector(".discovery-budget-metrics")?.innerText.includes("3.2M")', "cached usage reported separately");
        const before = (await invoke(window, "discovery_availability")).budget;
        assert.equal(before.tokens, 18);
        assert.equal(before.cached, 3_200_000);
        assert.equal(before.hold, null);
        await writeFile(join(dir, "cross-token-cap"), "go");
      }
      await visible(window, 'document.querySelector(".studio-discovery-work h1")?.textContent === "Discovery reached its execution limit"', `the ${mode} budget pause`);
      const stopped = await invoke(window, "discovery_availability");
      assert.equal(stopped.budget.hold, mode);
      assert.equal(stopped.template, mode === "time" ? "balanced" : "max_quality");
      await assert.rejects(invoke(window, "discovery_resume", { runtime: "claude", brief: null }), /execution budget/);
      if (mode === "tokens") {
        assert.equal(stopped.budget.tokens, 3_000_026);
        assert.equal(stopped.budget.cached, 3_200_000);
      }
      assert.ok(!(await readdir(dir)).includes("ran-past-budget"));
      console.log(`Electron: Discovery paused at its ${mode} limit with ${stopped.template}; progress and counters were saved.`);
    } finally {
      desktop?.window.destroy();
      await desktop?.backend.close();
      await rm(dir, { recursive: true, force: true });
    }
  }
}

async function verifySignedElectronUpdates() {
  const dir = await mkdtemp(join("/tmp", "cs-u-"));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const bytes = Buffer.from("signed test update payload");
  const digest = createHash("sha256").update(bytes).digest("hex");
  let manifest;
  let signature;
  let corrupt = true;
  let offline = false;
  let staged = 0;
  let restarted = 0;
  let desktop;

  const server = createServer((request, response) => {
    if (offline) return response.writeHead(503).end();
    if (request.url === "/releases/latest/download/electron-stable.json") return response.end(manifest);
    if (request.url === "/releases/latest/download/electron-stable.json.sig") return response.end(signature);
    if (request.url === "/releases/download/v9.0.0/Conclave-Studio-Electron-9.0.0-universal.zip") {
      return response.end(corrupt ? Buffer.alloc(bytes.length, 120) : bytes);
    }
    response.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const releases = `http://127.0.0.1:${server.address().port}/releases/`;
  const options = {
    enabled: true,
    releases,
    channel: releases + "latest/download/electron-stable.json",
    verify: async (body, signed) => {
      if (!verifySignature(null, Buffer.from(body), publicKey, Buffer.from(signed, "base64"))) throw new Error("Bad test signature");
    },
    stage: async (path, release) => {
      assert.equal(release.version, "9.0.0");
      assert.deepEqual(await readFile(path), bytes);
      staged += 1;
    },
    restart: () => { restarted += 1; },
  };
  function offer(minimum, valid = true) {
    manifest = JSON.stringify({
      schema: 1, channel: "electron-stable", version: "9.0.0", minimum,
      published: "2026-12-15T00:00:00Z", notes: "Signed channel smoke test.",
      archive: { url: releases + "download/v9.0.0/Conclave-Studio-Electron-9.0.0-universal.zip", size: bytes.length, sha256: digest },
    });
    signature = valid ? sign(null, Buffer.from(manifest), privateKey).toString("base64") : "invalid";
  }
  const marker = 'document.querySelector("[data-testid=required-update]")';
  async function dispose() {
    if (!desktop) return;
    desktop.window.destroy();
    await desktop.backend.close();
    desktop = undefined;
  }
  try {
    const fixtureOptions = await fixture(dir);
    const open = () => createDesktopWindow({ ...fixtureOptions, show: false, updateOptions: options });
    offer("9.0.0", false);
    desktop = await open();
    await visible(desktop.window, `document.querySelector(".graphite-board-workspace") && !document.querySelector(".graphite-splash") && !${marker}`, "the board after a rejected manifest signature");
    assert.equal(await invoke(desktop.window, "update_check").then(() => false, () => true), true);
    offer("0.0.0");
    await invoke(desktop.window, "update_check");
    await visible(desktop.window, 'document.body.innerText.includes("Conclave Studio 9.0.0 is ready")', "an optional signed update");

    offer("9.0.0");
    await invoke(desktop.window, "update_check");
    await visible(desktop.window, `${marker}?.innerText.includes("Update required to continue") && !document.querySelector(".graphite-board-workspace")`, "the mandatory update screen");
    await assert.rejects(invoke(desktop.window, "repo_path"), /required Studio update/);
    offer("0.0.0");
    await assert.rejects(invoke(desktop.window, "update_check"), /moved backwards/);
    assert.equal((await invoke(desktop.window, "update_status")).available.minimum, "9.0.0");
    offer("9.0.0");

    // Relaunch while offline. The same verified minimum is still enforced.
    await dispose();
    offline = true;
    desktop = await open();
    const { window } = desktop;
    await visible(window, `${marker}?.innerText.includes("9.0.0")`, "the saved mandatory policy while offline");
    await window.webContents.executeJavaScript('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
    assert.equal(await window.webContents.executeJavaScript(`Boolean(${marker})`), true);
    offline = false;
    await clickText(window, "Update and restart");
    await visible(window, `${marker}?.querySelector("[role=alert]")?.innerText.includes("signed manifest")`, "a corrupt ZIP rejected under the mandatory policy");
    assert.equal(staged, 0);
    corrupt = false;
    await clickText(window, "Retry update");
    await until(() => restarted === 1, "the staged update requesting a restart");
    assert.equal(staged, 1);
    const backups = await readdir(join(fixtureOptions.dataDir, "backups"));
    assert.ok(backups.length > 0);
    console.log("Electron: signature, optional update, minimum gate, offline cache, corrupted archive, backup and staged restart verified.");
  } finally {
    await dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
}

app.setName("Conclave Studio Electron Smoke Test");
const profile = mkdtempSync(join(tmpdir(), "conclave-electron-profile-"));
app.setPath("userData", profile);
process.on("exit", () => rmSync(profile, { recursive: true, force: true }));
// Let the test report an assertion even if cleanup closes the only window.
app.on("window-all-closed", () => {});
setTimeout(() => {
  console.error("Timed out waiting for the Electron desktop smoke test.");
  app.exit(1);
}, 90_000).unref();
app.whenReady().then(verifyLocalStartup).then(verifyStudioSignIn).then(verifyDesktop).then(verifyLiveDecisionReview).then(verifyPermissionFlow).then(verifyDiscovery).then(verifyDiscoveryRecovery).then(verifyDiscoveryBudget).then(verifySignedElectronUpdates).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
