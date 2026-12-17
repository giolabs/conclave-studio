import { useState } from "react";
import { useApi } from "../lib/api";
import { t } from "../lib/i18n";
import type { Board, BotStatus, Role } from "../lib/types";
import { Button } from "./ui/button";

export type TaskControls = {
  block: Board["start_block"];
  onStarted: (id: string, role: Role, notBefore: number) => void;
};

export function StartImplementation({ id, controls, status }: {
  id: string;
  controls: TaskControls;
  status?: BotStatus;
}) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const unavailable = status && status !== "idle" && status !== "blocked";
  const blocked = controls.block === "first_commit";

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      const notBefore = Date.now();
      const role = await api.startTask(id);
      controls.onStarted(id, role, notBefore);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid gap-1">
    {blocked ? <>
      <span className="font-medium text-bad">{t("First Git commit required")}</span>
      <span className="text-ink-2">{t("Review and commit the initial files in Git to start.")}</span>
    </> : unavailable && <span className="text-ink-2">{t("The assigned bot is busy.")}</span>}
    <Button size="sm" className="h-auto min-h-7 whitespace-normal px-1 py-1 text-xs" disabled={busy || blocked || Boolean(unavailable)} onClick={() => void start()}>
      {busy ? t("Starting implementation…") : t("Start implementation")}
    </Button>
    {error && <span role="alert" className="break-words text-bad">{error}</span>}
  </div>;
}
