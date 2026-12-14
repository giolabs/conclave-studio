// The update screens on sample data: the browser preview (`?update`, `?updated`) and the tests.
import type { ReadBack, UpdateApi, UpdateInfo, UpdateStatus } from "./update";

export const SAMPLE_UPDATE: UpdateInfo = {
  version: "0.1.5",
  current: "0.1.4",
  notes: "Intro line.\n\n## New\n\n- **Next step suggestions** on the Team board and the live flow.\n- Notification center and macOS notifications when a bot needs you.\n\n## Install\n\n- Download the dmg.\n",
  date: 1_797_100_000,
};

export const SAMPLE_READ_BACK: ReadBack[] = [
  { name: "Board", ok: true, detail: "6 cards" },
  { name: "Team", ok: true, detail: "6 bots" },
  { name: "Team models", ok: true, detail: "Balanced template" },
  { name: "Bot sessions", ok: true, detail: "12 kept events" },
];

/** `available` offers a release as soon as the screens listen; `updatedFrom` plays the first launch after an update. */
export function sampleUpdate({ available = false, updatedFrom = null as string | null, readBack = SAMPLE_READ_BACK, enabled = true, checkError = null as string | null } = {}): UpdateApi & { calls: string[] } {
  const calls: string[] = [];
  const status: UpdateStatus = { current: "0.1.4", enabled, launch: updatedFrom ? { updated_from: updatedFrom, backup: "~/Library/Application Support/uy.com.giolabs.conclave-studio/backups/20261212T182640Z-from-0.1.4", migrated: [] } : null, launch_error: null };
  return {
    calls,
    status: async () => status,
    check: async () => {
      calls.push("check");
      if (checkError) throw new Error(checkError);
      return available ? SAMPLE_UPDATE : null;
    },
    install: async (stopBots) => void calls.push(`install:${stopBots}`),
    whenIdle: async (enabled) => void calls.push(`whenIdle:${enabled}`),
    onQuit: async (enabled) => void calls.push(`onQuit:${enabled}`),
    selfCheck: async () => readBack,
    listen: async ({ available: offer }) => {
      if (available) setTimeout(() => offer(SAMPLE_UPDATE), 0);
      return () => {};
    },
  };
}
