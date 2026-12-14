// In-app updates (ADR-0004): what the update screens need from the backend. Tests and the
// browser preview pass their own implementation.
import * as backend from "./backend";

/** A newer release, as `update_check` and the `update-available` event give it. */
export interface UpdateInfo {
  version: string;
  current: string;
  /** Markdown from the release's notes. */
  notes: string;
  /** Seconds since 1970. */
  date: number | null;
}

export type UpdateStep = "bots" | "backup" | "download" | "install" | "restart";

export interface UpdateProgress {
  step: UpdateStep;
  downloaded: number;
  total: number | null;
}

/** What launching this version did to Studio's data folder. */
export interface Launch {
  updated_from: string | null;
  backup: string | null;
  migrated: string[];
}

export interface UpdateStatus {
  current: string;
  /** False in local builds, which have no update key: nothing is checked. */
  enabled: boolean;
  launch: Launch | null;
  launch_error: string | null;
}

/** One part of the open repository read back by the new version. */
export interface ReadBack {
  name: string;
  ok: boolean;
  detail: string;
}

export interface UpdateApi {
  status(): Promise<UpdateStatus>;
  check(): Promise<UpdateInfo | null>;
  /** Stop the bots when asked, back up, download, check the signature, install and restart. */
  install(stopBots: boolean): Promise<void>;
  /** Install once no bot is running. */
  whenIdle(enabled: boolean): Promise<void>;
  /** Install when the PO quits. */
  onQuit(enabled: boolean): Promise<void>;
  selfCheck(): Promise<ReadBack[]>;
  /** Listen for a newer release, the install's progress and a failed install. Returns the stop. */
  listen(handlers: { available: (info: UpdateInfo) => void; progress: (p: UpdateProgress) => void; failed: (message: string) => void; check: () => void }): Promise<() => void>;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

export const tauriUpdate: UpdateApi = {
  status: () => invoke("update_status"),
  check: () => invoke("update_check"),
  install: (stopBots) => invoke("update_install", { stopBots }),
  whenIdle: (enabled) => invoke("update_when_idle", { enabled }),
  onQuit: (enabled) => invoke("update_on_quit", { enabled }),
  selfCheck: () => invoke("update_self_check"),
  listen: async ({ available, progress, failed, check }) => {
    const { listen } = await import("@tauri-apps/api/event");
    const stops = await Promise.all([
      listen<UpdateInfo>("update-available", (e) => available(e.payload)),
      listen<UpdateProgress>("update-progress", (e) => progress(e.payload)),
      listen<string>("update-failed", (e) => failed(e.payload)),
      // "Check for Updates…" in the macOS app menu.
      listen("check-updates", () => check()),
    ]);
    return () => stops.forEach((stop) => stop());
  },
};

/** "Check for updates…" in the Help menu asks the update layer through this window event. */
export const CHECK_REQUEST = "conclave-check-updates";

export function requestUpdateCheck(): void {
  window.dispatchEvent(new Event(CHECK_REQUEST));
}

/** "Later" hides a release until the next day; a newer release shows at once. */
const LATER_KEY = "conclave-studio-update-later";
const DAY_MS = 24 * 3600 * 1000;

export function snoozed(version: string, now: number): boolean {
  const raw = localStorage.getItem(LATER_KEY);
  if (!raw) return false;
  const later = JSON.parse(raw) as { version: string; until: number };
  return later.version === version && later.until > now;
}

export function snooze(version: string, now: number): void {
  localStorage.setItem(LATER_KEY, JSON.stringify({ version, until: now + DAY_MS }));
}

/** The bullet lines of release notes, without the markdown marks, up to the install steps. */
export function noteLines(notes: string, max = 6): string[] {
  const install = notes.search(/^## Install/m);
  return (install < 0 ? notes : notes.slice(0, install))
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[-*] /.test(l))
    .map((l) => l.replace(/^[-*] /, "").replace(/\*\*|`/g, ""))
    .slice(0, max);
}

export function megabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

export function inTauri(): boolean {
  return backend.inTauri();
}
