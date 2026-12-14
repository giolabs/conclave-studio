import { useEffect, useState } from "react";
import { ROLES, TEAM } from "../../lib/format";
import { t } from "../../lib/i18n";
import { useReducedMotion } from "../../lib/motion";
import { APP_VERSION } from "../../lib/version";
import { Avatar } from "../Avatar";
import { graphiteEnabled } from "../graphite/TitleBar";
import { Logo } from "../home/Logo";

/** When the intro starts to leave, and when it hands over to Welcome. Reduce Motion holds a still frame instead. */
export const INTRO_LEAVE_MS = 3000;
export const INTRO_MS = 3700;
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
  if (graphiteEnabled()) return <Logo size={96} className="intro-logo" animated decorative />;
  return (
    <svg width={96} height={96} viewBox="0 0 96 96" aria-hidden className="intro-logo">
      <rect width="96" height="96" rx="24" fill="var(--accent)" />
      {STEPS.map(([x, y], i) => (
        <rect key={x} x={x} y={y} width="28" height="20" rx="4.5" fill="#FFFFFF" className="intro-step" style={{ animationDelay: `${450 + i * 90}ms` }} />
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
      <span
        key={role}
        className="intro-avatar absolute flex items-center justify-center rounded-full bg-primary font-mono font-semibold text-primary-foreground shadow-lg ring-[3px] ring-window"
        style={{ left, top, width: size, height: size, fontSize: size * 0.3, animationDelay: `${1300 + i * 110}ms` }}
      >
        {graphiteEnabled() ? <Avatar role={role} size={size} /> : ROLES[role].initials}
      </span>
    );
  });
}

/** Fades out after INTRO_LEAVE_MS, or as soon as the PO presses a key or clicks, and hands over once the fade is done. */
function useIntroTimer(onDone: () => void): [boolean, () => void] {
  const reduced = useReducedMotion();
  const [leaving, setLeaving] = useState(false);
  const fade = reduced ? 0 : INTRO_MS - INTRO_LEAVE_MS;
  useEffect(() => {
    const timer = setTimeout(() => setLeaving(true), reduced ? INTRO_STILL_MS : INTRO_LEAVE_MS);
    const skip = () => setLeaving(true);
    window.addEventListener("keydown", skip);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", skip);
    };
  }, [reduced]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onDone, fade);
    return () => clearTimeout(timer);
  }, [leaving, fade, onDone]);
  return [leaving, () => setLeaving(true)];
}

/** First launch only, before Welcome: the mark, the team joining around it, and the name. */
export function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, skip] = useIntroTimer(onDone);
  return (
    <div role="status" aria-label={t("Welcome to Conclave Studio")} onClick={skip} className={`intro fixed inset-0 z-[90] flex flex-col items-center justify-center bg-window ${leaving ? "intro-leave" : ""}`} data-tauri-drag-region>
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
      <button onClick={skip} className="absolute right-6 bottom-5 flex items-center gap-2 text-sm text-ink-3 hover:text-ink">
        {t("Skip")} <kbd className="rounded border border-line-strong px-1.5 font-mono text-2xs">esc</kbd>
      </button>
    </div>
  );
}
