import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification } from "electron";
import { startBackend } from "./backend.mjs";

const preload = fileURLToPath(new URL("./preload.cjs", import.meta.url));
const page = fileURLToPath(new URL("../dist/index.html", import.meta.url));

function makeWindow(show) {
  const window = new BrowserWindow({
    title: "Conclave Studio · Electron",
    titleBarStyle: "hiddenInset",
    width: 1512,
    height: 950,
    minWidth: 900,
    minHeight: 560,
    show,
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

function registerIpc(window, backend) {
  const channels = {
    // Reload the current renderer without relaxing the navigation guard.
    reload: () => window.webContents.reload(),
    invoke: (command, args) => {
      if (typeof command !== "string" || command.startsWith("host_")) {
        throw new Error("Invalid desktop command.");
      }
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

function keepRunsOnClose(window, backend) {
  let closing = false;
  window.on("close", (event) => {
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
      await backend.close();
      window.destroy();
    })().catch((error) => {
      dialog.showErrorBox("Conclave Studio · Electron", error.message);
      void backend.close().finally(() => window.destroy());
    }).finally(() => { closing = false; });
  });
}

export async function createDesktopWindow({ repo, show = true, dataDir = join(app.getPath("userData"), "studio"), backendEnv } = {}) {
  const window = makeWindow(show);
  const publish = (event, payload) => {
    if (!window.isDestroyed()) window.webContents.send("studio:event", event, payload);
  };
  const backend = startBackend({
    repo, dataDir, env: backendEnv, onEvent: publish,
    onConfirm: (request) => confirm(window, request),
    onFailure: (error) => publish("board-error", error.message),
  });
  const unregister = registerIpc(window, backend);
  window.once("closed", () => {
    unregister();
    void backend.close();
  });
  installMenu(publish);
  keepRunsOnClose(window, backend);
  try {
    await backend.request("repo_path");
    await window.loadFile(page);
    return { window, backend };
  } catch (error) {
    window.destroy();
    throw error;
  }
}
