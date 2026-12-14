import { useEffect, useState } from "react";
import { t } from "../../lib/i18n";
import { APP_VERSION } from "../../lib/version";
import { Logo } from "./Logo";
import { graphiteEnabled, GraphiteTitleBar } from "../graphite/TitleBar";

/** The splash stays at least this long, so it never flashes. */
export const SPLASH_MIN_MS = 600;
const FADE_MS = 200;

/**
 * Whether the launch splash is on screen: from the first render until Studio is ready and
 * the splash has shown for SPLASH_MIN_MS, plus its fade. `enabled` is false where the app
 * starts without one (tests, the browser preview).
 */
export function useSplash(enabled: boolean, ready: boolean): "on" | "leaving" | "off" {
  const [shown, setShown] = useState(false);
  const [phase, setPhase] = useState<"on" | "leaving" | "off">(enabled ? "on" : "off");
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setShown(true), SPLASH_MIN_MS);
    return () => clearTimeout(timer);
  }, [enabled]);
  useEffect(() => {
    if (phase === "on" && shown && ready) setPhase("leaving");
  }, [phase, shown, ready]);
  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = setTimeout(() => setPhase("off"), FADE_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  return phase;
}

/** Covers the window while Studio starts: the mark, the name and what it is opening. */
export function Splash({ opening, leaving }: { opening: string | null; leaving: boolean }) {
  const graphite = graphiteEnabled();
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("Starting Conclave Studio")}
      className={`splash fixed inset-0 z-[100] flex flex-col items-center justify-center bg-window ${leaving ? "splash-leave" : ""}`}
      data-tauri-drag-region
    >
      {graphite && <div className="absolute inset-x-0 top-0"><GraphiteTitleBar title="Conclave Studio" /></div>}
      <div className="splash-halo" aria-hidden />
      {graphite && <div className="graphite-orbit" aria-hidden><i /><i /><i /></div>}
      <Logo size={112} className="splash-logo relative" />
      <div className="splash-text relative mt-6 flex flex-col items-center">
        <p className="studio-splash-wordmark text-[30px] leading-9 font-semibold tracking-tight">Conclave Studio</p>
        <p className="mt-2 text-base text-ink-2">{graphite ? t("From idea to code, with your team in the loop.") : t("Software engineering, gone agentic.")}</p>
      </div>
      <div className="splash-progress relative mt-10 flex flex-col items-center gap-3">
        <div className="studio-splash-track h-1 w-48 overflow-hidden rounded-full bg-hover">
          <div className="splash-bar h-full w-1/3 rounded-full bg-primary" />
        </div>
        <p className="text-xs text-ink-3">{opening ? t("Opening {0}…", opening) : t("Starting…")}</p>
      </div>
      <p className="absolute bottom-6 font-mono text-2xs text-ink-3">v{APP_VERSION}</p>
    </div>
  );
}
