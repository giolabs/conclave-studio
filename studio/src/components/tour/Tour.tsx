import { ArrowLeft, ArrowRight } from "lucide-react";
import { type Ref, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "../../lib/i18n";
import { useReducedMotion } from "../../lib/motion";
import { type Rect, STOPS, placeCard } from "../../lib/tour";

const PAD = 6;
const RADIUS = 10;

/** The ringed element's box in the window, followed while it moves, or null when it is not on screen. */
function useTargetRect(target: string): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      const el = document.querySelector(`[data-tour="${target}"]`);
      const box = el?.getBoundingClientRect();
      const next = box && box.width > 0 && box.height > 0 ? { x: box.x - PAD, y: box.y - PAD, width: box.width + 2 * PAD, height: box.height + 2 * PAD } : null;
      setRect((old) => (old && next && old.x === next.x && old.y === next.y && old.width === next.width && old.height === next.height ? old : next));
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return rect;
}

/** A dimmed window with a rounded hole over the ringed element. */
function Scrim({ hole }: { hole: Rect | null }) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const r = hole ? Math.min(RADIUS, hole.width / 2, hole.height / 2) : 0;
  const cut = hole
    ? `M${hole.x + r} ${hole.y}H${hole.x + hole.width - r}A${r} ${r} 0 0 1 ${hole.x + hole.width} ${hole.y + r}V${hole.y + hole.height - r}A${r} ${r} 0 0 1 ${hole.x + hole.width - r} ${hole.y + hole.height}H${hole.x + r}A${r} ${r} 0 0 1 ${hole.x} ${hole.y + hole.height - r}V${hole.y + r}A${r} ${r} 0 0 1 ${hole.x + r} ${hole.y}Z`
    : "";
  return (
    <svg className="pointer-events-auto absolute inset-0 h-full w-full" aria-hidden>
      <path d={`M0 0H${w}V${h}H0Z${cut}`} fillRule="evenodd" className="fill-black/45 dark:fill-black/65" />
    </svg>
  );
}

function Dots({ at }: { at: number }) {
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {STOPS.map((_, i) => (
        <span key={i} className={`h-[5px] rounded-full ${i === at ? "w-3.5 bg-primary" : i < at ? "w-[5px] bg-primary" : "w-[5px] bg-line-strong"}`} />
      ))}
    </span>
  );
}

interface CoachmarkProps {
  ref: Ref<HTMLDivElement>;
  at: number;
  place: { x: number; y: number };
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
}

/** The card next to the ring: step, title, text and the buttons to move on. */
function Coachmark({ ref, at, place, onSkip, onBack, onNext }: CoachmarkProps) {
  const stop = STOPS[at];
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal
      aria-labelledby="tour-title"
      className="absolute flex w-[360px] flex-col gap-3 rounded-[10px] border border-line-strong bg-popover px-[18px] pt-4 pb-3.5 text-popover-foreground shadow-xl"
      style={{ left: place.x, top: place.y }}
    >
      <div className="flex items-center gap-2">
        <span className="text-2xs font-semibold tracking-wide text-primary uppercase">{t("Step {0} of {1}", at + 1, STOPS.length)}</span>
        <span className="flex-1" />
        <Dots at={at} />
      </div>
      <h2 id="tour-title" className="text-base font-semibold text-ink">{stop.title}</h2>
      <p className="text-[13px] leading-relaxed text-ink-2">{stop.body}</p>
      <div className="flex items-center gap-2 pt-1">
        <button onClick={onSkip} className="text-xs text-ink-3 hover:text-ink">
          {t("Skip tour")}
        </button>
        <span className="flex-1" />
        <Button variant="outline" size="sm" onClick={onBack} disabled={at === 0}>
          <ArrowLeft />
          {t("Back")}
        </Button>
        <Button size="sm" onClick={onNext} autoFocus>
          {at === STOPS.length - 1 ? t("Finish") : t("Next")}
          <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

interface TourProps {
  /** The stop shown, counted from 0. */
  at: number;
  onGo: (stop: number) => void;
  /** Leaves the tour: `finished` is true after Next on the last stop. */
  onEnd: (finished: boolean) => void;
}

/** One stop of the guided tour over the real app: a dimmed window, a ring and a coachmark. */
export function Tour({ at, onGo, onEnd }: TourProps) {
  const stop = STOPS[at];
  const hole = useTargetRect(stop.target);
  const reduced = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 360, height: 180 });
  useLayoutEffect(() => {
    const box = card.current?.getBoundingClientRect();
    if (box && (box.width !== size.width || box.height !== size.height)) setSize({ width: box.width, height: box.height });
  }, [at, size.width, size.height]);
  const next = useCallback(() => (at === STOPS.length - 1 ? onEnd(true) : onGo(at + 1)), [at, onEnd, onGo]);
  const back = useCallback(() => at > 0 && onGo(at - 1), [at, onGo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEnd(false);
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [next, back, onEnd]);
  const place = placeCard(hole, size, { width: window.innerWidth, height: window.innerHeight });
  return (
    <div className="fixed inset-0 z-40" data-testid="tour">
      <Scrim hole={hole} />
      {hole && (
        <div
          aria-hidden
          className={`pointer-events-none absolute rounded-[10px] ring-2 ring-primary ${reduced ? "" : "animate-pulse"}`}
          style={{ left: hole.x, top: hole.y, width: hole.width, height: hole.height }}
        />
      )}
      <Coachmark ref={card} at={at} place={place} onSkip={() => onEnd(false)} onBack={back} onNext={next} />
    </div>
  );
}
