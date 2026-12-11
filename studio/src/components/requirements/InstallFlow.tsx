import { useEffect, useRef, useState } from "react";
import type { RequirementsApi } from "../../lib/requirements";
import type { InstallMethod, InstallPlan, Requirement } from "../../lib/types";
import { InstallSheet } from "./InstallSheet";
import { ProgressSheet, type RunState } from "./ProgressSheet";
import { t } from "../../lib/i18n";

interface Run {
  method: InstallMethod;
  state: RunState;
  lines: string[];
  row: Requirement | undefined;
}

/** One run of a method: its output as it comes, then the tool's row read again. */
function useRun(api: RequirementsApi, tool: string, recheck: () => Promise<Requirement[]>) {
  const [run, setRun] = useState<Run | null>(null);
  const stopped = useRef(false);
  const patch = (change: Partial<Run>) => setRun((r) => (r ? { ...r, ...change } : r));
  const start = async (method: InstallMethod) => {
    stopped.current = false;
    setRun({ method, state: "running", lines: [], row: undefined });
    const addLine = (line: string) => setRun((r) => (r ? { ...r, lines: [...r.lines, line] } : r));
    let ok = false;
    try {
      ok = await api.run(tool, method.id, addLine);
    } catch (e) {
      addLine(String(e));
    }
    if (!ok) return patch({ state: stopped.current ? "stopped" : "failed" });
    patch({ state: "checking" });
    let rows: Requirement[] = [];
    try {
      rows = await recheck();
    } catch (e) {
      addLine(t("Could not check again: {0}", String(e)));
    }
    patch({ state: "done", row: rows.find((r) => r.id === tool) });
  };
  const stop = () => {
    stopped.current = true;
    return api.stop();
  };
  return { run, start, stop };
}

interface InstallFlowProps {
  api: RequirementsApi;
  tool: string;
  /** Read the requirements again and hand them back. */
  recheck: () => Promise<Requirement[]>;
  onClose: () => void;
}

/** Install or update one tool: choose the method, watch it run, see whether it worked. */
export function InstallFlow({ api, tool, recheck, onClose }: InstallFlowProps) {
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [logPath, setLogPath] = useState(t("the install log"));
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e));
  const { run, start, stop } = useRun(api, tool, recheck);
  useEffect(() => {
    setPlan(null);
    api.plan(tool).then(setPlan, fail);
    api.logPath().then(setLogPath, fail);
  }, [api, tool]);
  if (!plan) {
    return error ? (
      <div role="alert" onClick={onClose} className="fixed inset-x-0 top-3 z-20 mx-auto w-fit cursor-pointer rounded-[9px] border border-bad bg-surface px-3 py-1.5 text-xs text-bad">
        {error}
      </div>
    ) : null;
  }
  const terminal = (method: InstallMethod) => {
    setError(null);
    api.terminal(tool, method.id).then(onClose, fail);
  };
  if (!run) return <InstallSheet plan={plan} error={error} onCancel={onClose} onTerminal={terminal} onRun={(m) => start(m).catch(fail)} />;
  return (
    <ProgressSheet
      plan={plan}
      method={run.method}
      state={run.state}
      lines={error ? [...run.lines, error] : run.lines}
      row={run.row}
      logPath={logPath}
      onStop={() => stop().catch(fail)}
      onRetry={() => start(run.method).catch(fail)}
      onTerminal={() => terminal(run.method)}
      onClose={onClose}
    />
  );
}
