import { useEffect, useState } from "react";
import { TEAM } from "../../lib/format";
import { t } from "../../lib/i18n";
import { useReducedMotion } from "../../lib/motion";
import { APP_VERSION } from "../../lib/version";
import { Avatar } from "../Avatar";

/** When the intro starts to leave, and when it hands over to Welcome. Reduce Motion holds a still frame instead. */
export const INTRO_LEAVE_MS = 2600;
export const INTRO_MS = 3000;
export const INTRO_STILL_MS = 800;

const STAGE = 500;
const RING = 200;
const STEPS = [
  [20, 25],
  [35, 39],
  [50, 53],
];

/** The mark, drawn like Logo, with each step and the pulse animated on its own. */
function Mark() {
  return (
    <svg width={96} height={96} viewBox="0 0 96 96" aria-hidden className="intro-logo">
      <rect width="96" height="96" rx="24" fill="var(--accent)" />
      {STEPS.map(([x, y], i) => (
        <rect key={x} x={x} y={y} width="28" height="20" rx="4.5" fill="#FFFFFF" className="intro-step" style={{ animationDelay: `${300 + i * 60}ms` }} />
      ))}
      <circle cx="73" cy="35" r="5" fill="var(--pulse)" className="intro-dot" />
    </svg>
  );
}

/** The Product Owner on top, then the six bots around the ring. */
function Team() {
  return TEAM.map((role, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / TEAM.length;
    const size = role === "po" ? 52 : 44;
    const left = STAGE / 2 + RING * Math.cos(angle) - size / 2;
    const top = STAGE / 2 + RING * Math.sin(angle) - size / 2;
    return (
      <span key={role} className="intro-avatar absolute rounded-full shadow-lg ring-[3px] ring-window" style={{ left, top, animationDelay: `${900 + i * 70}ms` }}>
        <Avatar role={role} size={size} />
      </span>
    );
  });
}

/** Leaves after INTRO_MS, or at once on Esc, a click or any key. */
function useIntroTimer(onDone: () => void): boolean {
  const reduced = useReducedMotion();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const leave = setTimeout(() => setLeaving(true), reduced ? INTRO_STILL_MS : INTRO_LEAVE_MS);
    const done = setTimeout(onDone, reduced ? INTRO_STILL_MS : INTRO_MS);
    window.addEventListener("keydown", onDone);
    return () => {
      clearTimeout(leave);
      clearTimeout(done);
      window.removeEventListener("keydown", onDone);
    };
  }, [onDone, reduced]);
  return leaving;
}

/** First launch only, before Welcome: the mark, the team joining around it, and the name. */
export function Intro({ onDone }: { onDone: () => void }) {
  const leaving = useIntroTimer(onDone);
  return (
    <div role="status" aria-label={t("Welcome to Conclave Studio")} onClick={onDone} className={`intro fixed inset-0 z-[90] flex flex-col items-center justify-center bg-window ${leaving ? "intro-leave" : ""}`} data-tauri-drag-region>
      <div className="intro-body flex flex-col items-center">
        <div className="relative" style={{ width: STAGE, height: STAGE }} aria-hidden>
          <span className="intro-glow absolute inset-[100px] rounded-full" />
          <span className="intro-ring absolute inset-[50px] rounded-full border border-line-strong" />
          <span className="intro-ring intro-ring-inner absolute inset-[135px] rounded-full border border-line" />
          <span className="absolute top-[202px] left-[202px]">
            <Mark />
          </span>
          <Team />
        </div>
        <div className="intro-text flex flex-col items-center">
          <p className="text-xs font-semibold tracking-[0.2em] text-primary-text uppercase">{t("Welcome to")}</p>
          <p className="mt-2 text-[40px] leading-[48px] font-bold tracking-tight">Conclave Studio</p>
          <p className="intro-tagline mt-2.5 text-[17px] text-ink-2">{t("Software engineering, gone agentic.")}</p>
          <p className="intro-tagline mt-1.5 text-sm text-ink-3">{t("Your team is ready. You make the calls.")}</p>
        </div>
      </div>
      <p className="absolute bottom-6 font-mono text-2xs text-ink-3">v{APP_VERSION}</p>
      <button onClick={onDone} className="absolute right-6 bottom-5 flex items-center gap-2 text-sm text-ink-3 hover:text-ink">
        {t("Skip")} <kbd className="rounded border border-line-strong px-1.5 font-mono text-2xs">esc</kbd>
      </button>
    </div>
  );
}
