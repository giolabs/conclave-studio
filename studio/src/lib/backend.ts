export { inDesktop } from "./desktop";
import { desktopBridge, inDesktop, invoke, listen, pickDirectory } from "./desktop";
import type { Envelope } from "./bots";
import type { Board, InitOptions, InitPreview, InstallPlan, OnboardingState, Project, RepairChange, RepoInfo, Requirement, ToolCheck } from "./types";

export async function repoPath(): Promise<string | null> {
  return invoke<string | null>("repo_path");
}

export async function boardSnapshot(): Promise<Board | null> {
  return invoke<Board | null>("board_snapshot");
}

/** Open a repository, or switch to it. Fails while bots run in the one that is open. */
export async function openRepo(path: string): Promise<{ path: string; board: Board }> {
  const board = await invoke<Board>("open_repo", { path });
  return { path, board };
}

/** Ask for a folder with the native picker. Null when the PO cancels. */
export async function pickFolder(): Promise<string | null> {
  return pickDirectory("Open a repository");
}

/** Set the open repository up for conclave, with these choices or the detected defaults. */
export async function initRepo(options?: InitOptions): Promise<Board> {
  return invoke<Board>("init_repo", { options: options ?? null });
}

/** What setting the open repository up with these answers would write. Writes nothing. */
export async function initPreview(options: Partial<InitOptions>): Promise<InitPreview> {
  return invoke<InitPreview>("init_preview", { options });
}

export async function onboardingState(): Promise<OnboardingState> {
  return invoke<OnboardingState>("onboarding_state");
}

/** git and gh: version, and whether each is ready for the team. */
export async function onboardingTools(): Promise<ToolCheck[]> {
  return invoke<ToolCheck[]>("onboarding_tools");
}

/** Look at a folder without opening it: git, stack, and whether conclave is set up. */
export async function inspectRepo(path: string): Promise<RepoInfo> {
  return invoke<RepoInfo>("repo_inspect", { path });
}

/** End the first-launch screens. Resolves to the list of repositories that is kept. */
export async function finishOnboarding(importPrevious: boolean): Promise<Project[]> {
  return invoke<Project[]>("onboarding_finish", { importPrevious });
}

/** The repositories opened before, most recent first. */
export async function repoList(): Promise<Project[]> {
  return invoke<Project[]>("repo_list");
}

/** Closes the open repository; Studio shows the picker and starts there next time. */
export async function closeRepo(): Promise<Project[]> {
  return invoke<Project[]>("repo_close");
}

/** Take a repository off the list. Its files stay as they are. */
export async function forgetRepo(path: string): Promise<Project[]> {
  return invoke<Project[]>("repo_forget", { path });
}

/** Live updates: `board` when it changes, `board-error` when the repo can't be read. */
export async function onBoard(update: (b: Board) => void, fail: (message: string) => void): Promise<() => void> {
  const stopBoard = await listen<Board>("board", (e) => update(e.payload));
  const stopError = await listen<string>("board-error", (e) => fail(e.payload));
  return () => {
    stopBoard();
    stopError();
  };
}

/** Live `BotEvent`s from bot runs, already mapped from either runtime (R-0003-4). */
export async function onBotEvent(handle: (env: Envelope) => void): Promise<() => void> {
  return listen<Envelope>("bot-event", (e) => handle(e.payload));
}

export async function requirementsCheck(): Promise<Requirement[]> {
  return invoke<Requirement[]>("requirements_check");
}

export async function installPlan(tool: string): Promise<InstallPlan> {
  return invoke<InstallPlan>("install_plan", { toolId: tool });
}

/** Run one method of a tool's plan. Resolves with whether it succeeded, after its last line. */
export async function installRun(tool: string, method: string, onLine: (line: string) => void): Promise<boolean> {
  const stop = await listen<string>("install-output", (e) => onLine(e.payload));
  try {
    return await invoke<boolean>("install_run", { toolId: tool, method });
  } finally {
    stop();
  }
}

export async function installStop(): Promise<void> {
  return invoke<void>("install_stop");
}

/** Open Terminal on a method's command, or on the tool's sign-in when `method` is null. */
export async function installTerminal(tool: string, method: string | null): Promise<string> {
  return invoke<string>("install_terminal", { toolId: tool, method });
}

export async function installLog(): Promise<string> {
  return invoke<string>("install_log");
}

export async function repairChanges(): Promise<RepairChange[]> {
  return invoke<RepairChange[]>("repair_changes");
}

export async function repairApply(ids: string[]): Promise<string[]> {
  return invoke<string[]>("repair_apply", { ids });
}

/** What each bot's current turn reported before this window loaded. */
export async function botReplay(): Promise<Envelope[]> {
  return invoke<Envelope[]>("bot_replay");
}

/** Tell the app the window's language, so the bots write to the PO in it. */
export async function setUiLanguage(lang: string): Promise<void> {
  return invoke<void>("set_ui_language", { lang });
}

/** Keep an error of the webview in Studio's log file. */
export async function logError(message: string): Promise<void> {
  return invoke<void>("log_error", { message });
}

/** Show Studio's log in Finder. Resolves to its path. */
export async function openLogs(): Promise<string> {
  return invoke<string>("logs_open");
}

/** Open a page of the project in the default browser. */
export async function openLink(url: string): Promise<void> {
  if (!inDesktop()) {
    window.open(url, "_blank", "noopener");
    return;
  }
  await invoke("open_link", { url });
}

/** Show a macOS notification. Asks for permission the first time; false when it is not given. */
export async function notifyNative(title: string, body: string): Promise<boolean> {
  const bridge = desktopBridge();
  if (bridge) return bridge.notify(title, body);
  const n = await import("@tauri-apps/plugin-notification");
  const granted = (await n.isPermissionGranted()) || (await n.requestPermission()) === "granted";
  if (granted) n.sendNotification({ title, body });
  return granted;
}
