import { ArrowDownToLine, Loader, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { desktopBridge } from "../../lib/desktop";
import { t } from "../../lib/i18n";
import { megabytes, type UpdateApi, type UpdateInfo, type UpdateProgress } from "../../lib/update";
import { Button } from "../ui/button";
import { GraphiteTitleBar } from "../graphite/TitleBar";

export function useRequiredUpdate(api: UpdateApi) {
  const [checking, setChecking] = useState(() => Boolean(desktopBridge()));
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!desktopBridge()) return;
    let active = true;
    let stop: (() => void) | undefined;
    const available = (next: UpdateInfo) => {
      if (active && next.minimum) setInfo(next);
    };
    void api.listen({
      available,
      progress: (next) => { if (active) setProgress(next); },
      failed: (message) => { if (active) { setWorking(false); setError(message); } },
      check: () => { void api.check().catch(() => {}); },
    }).then((cleanup) => { if (active) stop = cleanup; else cleanup(); }, () => {});
    void api.status().then(async (status) => {
      if (status.available?.minimum) available(status.available);
      else if (status.enabled) {
        const next = await api.check();
        if (next) available(next);
      }
    }).catch(() => {}).finally(() => { if (active) setChecking(false); });
    return () => { active = false; stop?.(); };
  }, [api]);

  const install = () => {
    if (working) return;
    setWorking(true);
    setError("");
    setProgress(null);
    // A newer signed release might be available after a failed attempt; the cached
    // account of the minimum remains in force when checking the network fails.
    void api.check().catch(() => {}).then(() => api.install(true)).catch((failure: unknown) => {
      setWorking(false);
      setError(String(failure));
    });
  };
  return { checking, info, progress, working, error, install };
}

export function RequiredUpdate({ info, progress, working, error, onInstall }: {
  info: UpdateInfo;
  progress: UpdateProgress | null;
  working: boolean;
  error: string;
  onInstall: () => void;
}) {
  const steps = {
    bots: t("Saving bot sessions…"),
    backup: t("Backing up Studio data…"),
    download: t("Downloading the signed update…"),
    install: t("Verifying and staging the update…"),
    restart: t("Restarting Studio…"),
  };
  const downloaded = working && progress?.step === "download" ? progress : null;
  return (
    <div className="studio-required-update" data-testid="required-update">
      <GraphiteTitleBar title="Conclave Studio" />
      <main className="studio-required-update-card" aria-labelledby="required-update-title">
        <span className="studio-required-update-icon"><ShieldCheck size={28} aria-hidden /></span>
        <h1 id="required-update-title">{t("Update required to continue")}</h1>
        <p>{t("This version of Studio is below the minimum supported version. Install the signed update to open your workspace.")}</p>
        <dl>
          <div><dt>{t("Installed version")}</dt><dd>{info.current}</dd></div>
          <div><dt>{t("Minimum version")}</dt><dd>{info.minimum}</dd></div>
          <div><dt>{t("Available version")}</dt><dd>{info.version}</dd></div>
        </dl>
        <p>{t("Studio keeps your local projects and backs up its settings. Running bots stop before restart and can be continued afterward.")}</p>
        {working && (
          <div role="status" className="studio-required-update-progress">
            <p>{progress ? steps[progress.step] : t("Checking the update channel…")}</p>
            {downloaded?.total && <progress aria-label={t("Update download progress")} max={downloaded.total} value={downloaded.downloaded} />}
            {downloaded && <p>{megabytes(downloaded.downloaded)}{downloaded.total ? ` / ${megabytes(downloaded.total)}` : ""}</p>}
          </div>
        )}
        {error && <p role="alert" className="studio-required-update-error">{t("The update could not finish. Check your connection and try again.")}<small>{error}</small></p>}
        <Button autoFocus disabled={working} onClick={onInstall}>
          {working ? <Loader size={15} className="animate-spin motion-reduce:animate-none" /> : <ArrowDownToLine size={15} />}
          {working ? t("Updating Studio…") : error ? t("Retry update") : t("Update and restart")}
        </Button>
      </main>
    </div>
  );
}
