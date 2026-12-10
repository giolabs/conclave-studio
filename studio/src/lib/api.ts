// What the inbox and document screens need from the backend. `tauriApi` calls the Rust
// commands; tests and the browser preview pass their own implementation.
import { createContext, useContext } from "react";
import type { DocumentView, InboxItem, Outcome } from "./types";

export interface Api {
  inbox(): Promise<InboxItem[]>;
  document(id: string): Promise<DocumentView>;
  diff(path: string, commit: string): Promise<string>;
  answer(id: string, line: number, key: string, note: string | null): Promise<void>;
  requestChanges(id: string, note: string): Promise<void>;
  runCheck(id: string): Promise<Outcome[]>;
  /** Shows the native confirmation in the backend. Resolves to the new status, or null when cancelled. */
  accept(id: string): Promise<string | null>;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const tauriApi: Api = {
  inbox: () => call("inbox_items"),
  document: (id) => call("document_view", { id }),
  diff: (path, commit) => call("document_diff", { path, commit }),
  answer: (id, line, key, note) => call("answer_question", { id, line, key, note }),
  requestChanges: (id, note) => call("request_changes", { id, note }),
  runCheck: (id) => call("run_check", { id }),
  accept: (id) => call("accept", { id }),
};

export const ApiContext = createContext<Api>(tauriApi);

export function useApi(): Api {
  return useContext(ApiContext);
}

/** Which status a document leaves when the PO accepts it. */
export const ACCEPTABLE_FROM: Record<string, string> = { idea: "draft", adr: "proposed", spec: "draft" };
