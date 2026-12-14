import { app, dialog } from "electron";
import { createDesktopWindow } from "./window.mjs";

app.setName("Conclave Studio Electron");
app.on("window-all-closed", () => app.quit());

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const repo = args[0] === "--repo" ? args[1] : args[0];
app.whenReady().then(() => createDesktopWindow({ repo })).catch((error) => {
  dialog.showErrorBox("Conclave Studio · Electron", error.message);
  app.exit(1);
});
