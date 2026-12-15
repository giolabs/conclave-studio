// Errors of the webview go to Studio's log file, so a problem can be read after it happened.
import * as backend from "./backend";

/** Keep `message` in the log. In a plain browser there is no log file and nothing happens. */
export function report(message: string): void {
  if (!backend.inDesktop()) return;
  // The log is the last place an error can go: when it fails too, the console still has both.
  backend.logError(message).catch((e: unknown) => console.error("could not write Studio's log:", e, message));
}

/** Report what no code caught: script errors and promises nobody handled. */
export function reportUncaught(): void {
  window.addEventListener("error", (e) => report(`${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => report(`unhandled rejection: ${String(e.reason)}`));
}
