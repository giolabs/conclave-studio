import { useEffect, useState } from "react";
import { t } from "../../lib/i18n";
import { APP_VERSION } from "../../lib/version";
import { useReducedMotion } from "../../lib/motion";
import { Logo } from "./Logo";
import { graphiteEnabled, GraphiteTitleBar } from "../graphite/TitleBar";

/** The splash stays at least this long, so it never flashes. */
export const SPLASH_MIN_MS = 600;
const FADE_MS = 200;
// The full entrance finishes at 1100 ms. Reduced motion keeps Pencil's 900 ms hold.
const GRAPHITE_ENTRANCE_MS = 1100;
const GRAPHITE_STILL_MS = 900;
const GRAPHITE_FADE_MS = 240;

/**
 * Whether the launch splash is on screen: from the first render until Studio is ready and
 * the splash has shown for its minimum duration, plus its fade. `enabled` is false where the app
 * starts without one (tests, the browser preview).
 */
export function useSplash(enabled: boolean, ready: boolean): "on" | "leaving" | "off" {
  const graphite = graphiteEnabled();
  const reduced = useReducedMotion();
  const minimum = graphite ? reduced ? GRAPHITE_STILL_MS : GRAPHITE_ENTRANCE_MS : SPLASH_MIN_MS;
  const fade = graphite && !reduced ? GRAPHITE_FADE_MS : FADE_MS;
  const [shown, setShown] = useState(false);
  const [phase, setPhase] = useState<"on" | "leaving" | "off">(enabled ? "on" : "off");
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setShown(true), minimum);
    return () => clearTimeout(timer);
  }, [enabled, minimum]);
  useEffect(() => {
    if (phase === "on" && shown && ready) setPhase("leaving");
  }, [phase, shown, ready]);
  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = setTimeout(() => setPhase("off"), fade);
    return () => clearTimeout(timer);
  }, [phase, fade]);
  return phase;
}

/** Covers the window while Studio starts: the mark, the name and what it is opening. */
export function Splash({ opening, leaving }: { opening: string | null; leaving: boolean }) {
  const graphite = graphiteEnabled();
  const status = opening ? t("Opening {0}…", opening) : t("Starting…");
  if (graphite) {
    return (
      <div role="status" aria-live="polite" aria-label={t("Starting Conclave Studio")}
        className={`graphite-splash fixed inset-0 z-[100] overflow-hidden bg-window ${leaving ? "graphite-splash-leave" : ""}`}
        data-tauri-drag-region>
        <div className="absolute inset-x-0 top-0 z-10"><GraphiteTitleBar title="Conclave Studio" /></div>
        <div className="graphite-splash-atmosphere" aria-hidden>
          <div className="graphite-splash-glow"><i /></div>
          <div className="graphite-splash-rings"><i /><i /><i /><b /><b /><b /></div>
        </div>
        <div className="graphite-splash-brand">
          <div className="graphite-splash-tile"><Logo size={112} animated decorative /></div>
          <p className="graphite-splash-name">Conclave Studio</p>
          <p className="graphite-splash-tagline text-ink-2">{t("From idea to code, with your team in the loop.")}</p>
        </div>
        <div className="graphite-splash-progress">
          <div className="graphite-splash-track" aria-hidden><i /></div>
          <p className="text-xs text-ink-3">{status}</p>
        </div>
        <p className="graphite-splash-version font-mono text-2xs text-ink-3">v{APP_VERSION}</p>
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("Starting Conclave Studio")}
      className={`splash fixed inset-0 z-[100] flex flex-col items-center justify-center bg-window ${leaving ? "splash-leave" : ""}`}
      data-tauri-drag-region
    >
      <div className="splash-halo" aria-hidden />
      <Logo size={112} className="splash-logo relative" />
      <div className="splash-text relative mt-6 flex flex-col items-center">
        <p className="studio-splash-wordmark text-[30px] leading-9 font-semibold tracking-tight">Conclave Studio</p>
        <p className="mt-2 text-base text-ink-2">{t("Software engineering, gone agentic.")}</p>
      </div>
      <div className="splash-progress relative mt-10 flex flex-col items-center gap-3">
        <div className="studio-splash-track h-1 w-48 overflow-hidden rounded-full bg-hover">
          <div className="splash-bar h-full w-1/3 rounded-full bg-primary" />
        </div>
        <p className="text-xs text-ink-3">{status}</p>
      </div>
      <p className="absolute bottom-6 font-mono text-2xs text-ink-3">v{APP_VERSION}</p>
    </div>
  );
}
