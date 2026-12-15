/** The shared renderer talks to either local desktop host. Browser previews have neither. */
interface ElectronDesktop {
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  listen(event: string, listener: (payload: unknown) => void): () => void;
  reload(): Promise<void>;
  pickDirectory(title: string): Promise<string | null>;
  notify(title: string, body: string): Promise<boolean>;
}

declare global {
  interface Window {
    conclaveDesktop?: ElectronDesktop;
  }
}

export function desktopBridge(): ElectronDesktop | undefined {
  return typeof window === "undefined" ? undefined : window.conclaveDesktop;
}

export function inDesktop(): boolean {
  return typeof window !== "undefined" && (!!desktopBridge() || "__TAURI_INTERNALS__" in window);
}

export async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const bridge = desktopBridge();
  if (bridge) return bridge.invoke(command, args) as Promise<T>;
  const tauri = await import("@tauri-apps/api/core");
  return tauri.invoke<T>(command, args);
}

export async function listen<T>(event: string, handle: (event: { payload: T }) => void): Promise<() => void> {
  const bridge = desktopBridge();
  if (bridge) return bridge.listen(event, (payload) => handle({ payload: payload as T }));
  const tauri = await import("@tauri-apps/api/event");
  return tauri.listen<T>(event, handle);
}

export async function pickDirectory(title: string): Promise<string | null> {
  const bridge = desktopBridge();
  if (bridge) return bridge.pickDirectory(title);
  const { open } = await import("@tauri-apps/plugin-dialog");
  const path = await open({ directory: true, title });
  return typeof path === "string" ? path : null;
}
