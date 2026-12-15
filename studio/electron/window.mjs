import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification } from "electron";
import { startBackend } from "./backend.mjs";
import { electronUpdates } from "./updater.mjs";

const preload = fileURLToPath(new URL("./preload.cjs", import.meta.url));
const page = fileURLToPath(new URL("../dist/index.html", import.meta.url));
const signedChannel = fileURLToPath(new URL("./signed-update-channel", import.meta.url));

function makeWindow() {
  const window = new BrowserWindow({
    title: "Conclave Studio",
    titleBarStyle: "hiddenInset",
    width: 1512,
    height: 950,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: "#151513",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: "persist:conclave-studio-electron",
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.session.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*"] },
    (_details, respond) => respond({ cancel: true }),
  );
  return window;
}

async function confirm(window, { title, message, button, cancel = "Cancel" }) {
  const { response } = await dialog.showMessageBox(window, {
    title, message, type: "warning", buttons: [button, cancel], defaultId: 1, cancelId: 1,
  });
  return response === 0;
}

function registerIpc(window, backend, updates) {
  const updateCommands = new Map([
    ["update_status", () => updates.status()],
    ["update_check", () => updates.check()],
    ["update_install", (args) => updates.install(args?.stopBots === true)],
    ["update_on_quit", (args) => updates.onQuit(args?.enabled === true)],
    ["update_when_idle", (args) => updates.whenIdle(args?.enabled === true)],
  ]);
  const channels = {
    // Reload the current renderer without relaxing the navigation guard.
    reload: () => window.webContents.reload(),
    invoke: (command, args) => {
      if (typeof command !== "string" || command.startsWith("host_")) {
        throw new Error("Invalid desktop command.");
      }
      const update = updateCommands.get(command);
      if (update) return update(args);
      if (updates.required) throw new Error("Install the required Studio update to continue.");
      return backend.request(command, args);
    },
    pickDirectory: async (title) => {
      const selection = await dialog.showOpenDialog(window, {
        properties: ["openDirectory"], title,
      });
      return selection.canceled ? null : selection.filePaths[0] ?? null;
    },
    notify: (title, body) => {
      if (!Notification.isSupported()) return false;
      new Notification({ title, body }).show();
      return true;
    },
  };
  for (const [channel, handler] of Object.entries(channels)) {
    ipcMain.handle(`studio:${channel}`, (event, ...args) => {
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
        throw new Error("Invalid desktop IPC sender.");
      }
      return handler(...args);
    });
  }
  return () => Object.keys(channels).forEach((name) => ipcMain.removeHandler(`studio:${name}`));
}

function installMenu(publish) {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu", submenu: [{ role: "about" }, { label: "Check for Updates…", click: () => publish("check-updates", null) },
      { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" },
      { role: "unhide" }, { type: "separator" }, { role: "quit" }] },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]));
}

function keepRunsOnClose(window, backend, updates) {
  let closing = false;
  window.on("close", (event) => {
    if (updates.restarting) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    void (async () => {
      const message = await backend.request("host_quit_message");
      if (message && !await confirm(window, {
        title: "Quit Conclave Studio?",
        message,
        button: "Quit",
        cancel: "Keep working",
      })) return;
      if (updates.wantsUpdateOnQuit) {
        await updates.install(Boolean(message)).catch(() => {});
        return;
      }
      await backend.close();
      window.destroy();
    })().catch((error) => {
      dialog.showErrorBox("Conclave Studio", error.message);
      void backend.close().finally(() => window.destroy());
    }).finally(() => { closing = false; });
  });
}

export async function createDesktopWindow({ repo, show = true, dataDir = join(app.getPath("userData"), "studio"), backendEnv, updateOptions } = {}) {
  const window = makeWindow();
  const firstPaint = show ? new Promise((resolve) => {
    window.once("ready-to-show", resolve);
    window.once("closed", resolve);
  }) : null;
  const publish = (event, payload) => {
    if (!window.isDestroyed()) window.webContents.send("studio:event", event, payload);
  };
  const backend = startBackend({
    repo, dataDir, env: backendEnv, onEvent: publish,
    binary: app.isPackaged ? join(process.resourcesPath, "conclave-studio-electron") : undefined,
    onConfirm: (request) => confirm(window, request),
    onFailure: (error) => publish("board-error", error.message),
  });
  const updates = electronUpdates({
    enabled: app.isPackaged && process.platform === "darwin" && existsSync(signedChannel),
    backend, dataDir, publish,
    ...updateOptions,
  });
  const unregister = registerIpc(window, backend, updates);
  let stopUpdates;
  window.once("closed", () => {
    unregister();
    stopUpdates?.();
    void backend.close();
  });
  installMenu(publish);
  keepRunsOnClose(window, backend, updates);
  try {
    await updates.load();
    await backend.request("repo_path");
    await window.loadFile(page);
    if (firstPaint) {
      await firstPaint;
      if (window.isDestroyed()) return { window, backend };
      window.show();
    }
    stopUpdates = updates.start();
    return { window, backend };
  } catch (error) {
    window.destroy();
    throw error;
  }
}
