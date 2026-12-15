import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importLegacyProfile } from "./profile.mjs";

async function fixture(context) {
  const appData = await mkdtemp(join(tmpdir(), "conclave-profile-"));
  context.after(() => rm(appData, { recursive: true, force: true }));
  const destination = join(appData, "Conclave Studio", "studio");
  const tauri = join(appData, "uy.com.giolabs.conclave-studio");
  await mkdir(tauri);
  await writeFile(join(tauri, "repos.txt"), "/projects/from-tauri\n");
  await writeFile(join(tauri, "onboarding-done"), "1");
  await writeFile(join(tauri, "closed"), "1");
  return { appData, destination, tauri };
}

test("copies projects and onboarding from Tauri without modifying the source", async (context) => {
  const { appData, destination, tauri } = await fixture(context);
  await symlink(join(tauri, "repos.txt"), join(tauri, "data-version"));
  await importLegacyProfile(appData, destination);
  assert.equal(await readFile(join(destination, "repos.txt"), "utf8"), "/projects/from-tauri\n");
  assert.equal(await readFile(join(destination, "onboarding-done"), "utf8"), "1");
  assert.equal(await readFile(join(destination, "closed"), "utf8"), "1");
  await assert.rejects(readFile(join(destination, "data-version")), { code: "ENOENT" });
  assert.equal(await readFile(join(tauri, "repos.txt"), "utf8"), "/projects/from-tauri\n");
});

test("prefers the Electron pilot and preserves an existing destination", async (context) => {
  const { appData, destination } = await fixture(context);
  const pilot = join(appData, "Conclave Studio Electron", "studio");
  await mkdir(pilot, { recursive: true });
  await writeFile(join(pilot, "repos.txt"), "/projects/from-pilot\n");
  await writeFile(join(pilot, "electron-stable.json"), "cached signed policy");
  await importLegacyProfile(appData, destination);
  assert.equal(await readFile(join(destination, "repos.txt"), "utf8"), "/projects/from-pilot\n");
  assert.equal(await readFile(join(destination, "electron-stable.json"), "utf8"), "cached signed policy");
  await writeFile(join(destination, "repos.txt"), "/projects/current\n");
  await importLegacyProfile(appData, destination);
  assert.equal(await readFile(join(destination, "repos.txt"), "utf8"), "/projects/current\n");
});
