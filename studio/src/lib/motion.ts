// Motion that follows macOS Reduce Motion, which the webview exposes as
// `prefers-reduced-motion: reduce` (SPEC-0004, "Animate the live process").
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export function useReducedMotion(): boolean {
  const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY) : null;
  const [reduced, setReduced] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [media]);
  return reduced;
}

export const SLIDE_MS = 380;

/**
 * Slide elements marked `data-flip-id` from where they were to where they are now (FLIP), so
 * a card glides to its new column. Does nothing with Reduce Motion on.
 */
export function useFlip(container: RefObject<HTMLElement | null>, reduced: boolean, deps: unknown[]) {
  const last = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const now = new Map<string, DOMRect>();
    root.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((el) => {
      const id = el.dataset.flipId as string;
      const rect = el.getBoundingClientRect();
      now.set(id, rect);
      const before = last.current.get(id);
      if (!before || reduced || typeof el.animate !== "function") return;
      const dx = before.left - rect.left;
      const dy = before.top - rect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: SLIDE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    });
    last.current = now;
  }, deps);
}

/** True for `ms` after `key` changes (not on first render): drives one-shot animations. */
export function useFlash(key: string | null, ms: number): boolean {
  const [on, setOn] = useState(false);
  const first = useRef(key);
  useEffect(() => {
    if (key === null || key === first.current) return;
    first.current = key;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return on;
}
