import { useEffect, useState } from "react";
import { STOPS, type TourPlace, onStartTour, openGuide, readProgress, writeProgress } from "../../lib/tour";
import { Tour } from "./Tour";
import { TourDone, TourWelcome } from "./TourDialogs";

type Phase = { welcome: true } | { stop: number } | { done: true } | null;

/** Records a stop as seen, for the ticks in Help. */
function see(stop: number) {
  const progress = readProgress();
  if (!progress.seen.includes(stop)) writeProgress({ ...progress, seen: [...progress.seen, stop] });
}

function markOffered() {
  writeProgress({ ...readProgress(), offered: true });
}

interface TourLayerProps {
  /** Opens the screen a stop needs. */
  go: (place: TourPlace) => void;
  /** Focuses the box that sends an idea to the PM bot. */
  onIdea: () => void;
}

/**
 * The guided tour on top of the app: the welcome offered once, the stops, and the closing dialog.
 * Help starts it again, at the first stop or at a chapter.
 */
export function TourLayer({ go, onIdea }: TourLayerProps) {
  const [phase, setPhase] = useState<Phase>(() => (readProgress().offered ? null : { welcome: true }));
  useEffect(() => onStartTour((stop) => setPhase({ stop })), []);
  const at = phase && "stop" in phase ? phase.stop : null;
  useEffect(() => {
    if (at === null) return;
    go(STOPS[at].place);
    see(at);
    // `go` is a new function on every render of the app; the stop alone decides the screen.
  }, [at]);
  if (!phase) return null;
  if ("welcome" in phase) {
    return (
      <TourWelcome
        onStart={() => {
          markOffered();
          setPhase({ stop: 0 });
        }}
        onLater={() => {
          markOffered();
          setPhase(null);
        }}
      />
    );
  }
  if ("done" in phase) {
    const close = () => setPhase(null);
    return (
      <TourDone
        onClose={close}
        onGuide={() => {
          close();
          openGuide();
        }}
        onIdea={() => {
          close();
          go({ screen: "board" });
          onIdea();
        }}
      />
    );
  }
  return <Tour at={phase.stop} onGo={(stop) => setPhase({ stop })} onEnd={(finished) => setPhase(finished ? { done: true } : null)} />;
}
