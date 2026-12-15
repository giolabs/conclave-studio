import { app, dialog } from "electron";
import { createDesktopWindow } from "./window.mjs";
import { importLegacyProfile } from "./profile.mjs";
import { join } from "node:path";

app.setName("Conclave Studio");
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("window-all-closed", () => app.quit());

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const repo = args[0] === "--repo" ? args[1] : args[0];
app.whenReady().then(async () => {
  const dataDir = join(app.getPath("userData"), "studio");
  if (app.isPackaged && process.platform === "darwin") {
    await importLegacyProfile(app.getPath("appData"), dataDir);
  }
  const { window } = await createDesktopWindow({ repo, dataDir });
  app.on("second-instance", () => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
}).catch((error) => {
  dialog.showErrorBox("Conclave Studio", error.message);
  app.exit(1);
});
