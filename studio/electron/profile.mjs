import { constants } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

const sharedFiles = ["repos.txt", "onboarding-done", "closed", "data-version", "last-version"];
const profiles = [
  { path: ["Conclave Studio Electron", "studio"], files: [...sharedFiles, "studio-identity.json", "electron-stable.json"] },
  { path: ["uy.com.giolabs.conclave-studio"], files: sharedFiles },
];

async function fileInfo(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

export async function importLegacyProfile(appData, destination) {
  if (await fileInfo(destination)) return;

  for (const profile of profiles) {
    const source = join(appData, ...profile.path);
    if (!(await fileInfo(source))?.isDirectory()) continue;
    const files = [];
    for (const name of profile.files) {
      if ((await fileInfo(join(source, name)))?.isFile()) files.push(name);
    }
    if (!files.length) continue;

    // Stage alongside the destination so a failed copy cannot leave a partial profile.
    const parent = dirname(destination);
    await mkdir(parent, { recursive: true });
    const staging = await mkdtemp(join(parent, ".profile-import-"));
    try {
      for (const name of files) {
        await copyFile(join(source, name), join(staging, name), constants.COPYFILE_EXCL);
      }
      if (!(await fileInfo(destination))) await rename(staging, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    return;
  }
}
