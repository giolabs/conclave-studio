// Converting a project's documents to conclave documents when it opens: a background scan,
// the PO's choice, then a conversion with live progress and the project opened again.
// Tests and the browser preview pass their own `ConvertApi`.
import { useCallback, useEffect, useRef, useState } from "react";

export type ConvertPlan = "convert" | "context" | "keep";

export interface Found {
  format: "scrum" | "openspec" | "spec_kit" | "gsd" | "adr_folder" | "mvp_idea" | "agent_rules";
  path: string;
  counts: { label: string; n: number }[];
  plan: ConvertPlan;
}

export interface Scan {
  found: Found[];
  pending: number;
  grey_zones: number;
  blocked: string | null;
  dismissed: boolean;
  offer: boolean;
}

export type Progress =
  | { step: "branch"; name: string | null }
  | { step: "file"; done: number; total: number; from: string; to: string; id: string; grey_zones: number }
  | { step: "checked"; documents: number; errors: number; grey_zones: number };

export type Checked = Extract<Progress, { step: "checked" }>;
export type FileDone = Extract<Progress, { step: "file" }>;

export interface ConvertApi {
  scan(): Promise<Scan>;
  dismiss(): Promise<void>;
  run(path: string): Promise<Checked>;
  listen(on: (p: Progress) => void): Promise<() => void>;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(command, args);
}

export const tauriConvert: ConvertApi = {
  scan: () => invoke("convert_scan"),
  dismiss: () => invoke("convert_dismiss"),
  run: (path) => invoke("convert_run", { path }),
  listen: async (on) => {
    const { listen } = await import("@tauri-apps/api/event");
    return listen<Progress>("convert-progress", (e) => on(e.payload));
  },
};

/** Where a conversion is: the screen draws its steps from this. */
export interface Run {
  path: string;
  branch: string | null | undefined;
  files: FileDone[];
  total: number;
  checked: Checked | null;
  reopening: boolean;
  error: string | null;
}

export type ConvertState =
  | { phase: "idle" }
  | { phase: "scanning" }
  | { phase: "offer"; scan: Scan }
  | { phase: "running"; run: Run }
  | { phase: "done"; checked: Checked; branch: string | null };

// "Not now" lasts until Studio quits; "Don't ask again" is saved in the project.
const notNow = new Set<string>();

/** The scan when a set-up project opens, and the conversion the PO starts from its dialog. */
export function useConvert(path: string | undefined, initialized: boolean, api: ConvertApi, reopen: (path: string) => Promise<void>) {
  const [state, setState] = useState<ConvertState>({ phase: "idle" });
  const runRef = useRef<Run | null>(null);
  useEffect(() => {
    if (!path || !initialized || notNow.has(path)) return setState({ phase: "idle" });
    let live = true;
    setState({ phase: "scanning" });
    api.scan().then(
      (scan) => live && setState(scan.offer ? { phase: "offer", scan } : { phase: "idle" }),
      () => live && setState({ phase: "idle" }),
    );
    return () => {
      live = false;
    };
  }, [path, initialized, api]);

  const update = (change: Partial<Run>) => {
    if (!runRef.current) return;
    runRef.current = { ...runRef.current, ...change };
    setState({ phase: "running", run: runRef.current });
  };
  const onProgress = (p: Progress) => {
    const files = runRef.current?.files ?? [];
    if (p.step === "branch") update({ branch: p.name });
    else if (p.step === "file") update({ files: [...files, p], total: p.total });
    else update({ checked: p });
  };
  const start = useCallback(
    async (target: string, total: number) => {
      runRef.current = { path: target, branch: undefined, files: [], total, checked: null, reopening: false, error: null };
      setState({ phase: "running", run: runRef.current });
      let stop = () => {};
      try {
        stop = await api.listen(onProgress);
        const checked = await api.run(target);
        update({ checked, reopening: true });
        await reopen(target);
        setState({ phase: "done", checked, branch: runRef.current?.branch ?? null });
      } catch (e) {
        update({ error: String(e), reopening: false });
      } finally {
        stop();
      }
    },
    // `update` and `onProgress` only touch the ref and the state setter.
    [api, reopen],
  );
  const later = () => {
    if (path) notNow.add(path);
    setState({ phase: "idle" });
  };
  const never = () => {
    setState({ phase: "idle" });
    return api.dismiss();
  };
  /** Leave the failed conversion and open the project as it is now. */
  const giveUp = async () => {
    const target = runRef.current?.path;
    setState({ phase: "idle" });
    if (target) {
      notNow.add(target);
      await reopen(target);
    }
  };
  return { state, start, later, never, giveUp, close: () => setState({ phase: "idle" }) };
}
