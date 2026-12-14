import { PanelRight } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { t } from "./i18n";

const PREFIX = "conclave-studio-width-";
const STEP = 16;

export interface Panel {
  width: number;
  initial: number;
  min: number;
  max: number;
  resize: (width: number) => void;
  /** Folded to a thin rail, to leave the room to the main area. */
  collapsed: boolean;
  toggle: () => void;
}

function stored(key: string, min: number, max: number): number | null {
  const raw = Number(localStorage.getItem(PREFIX + key));
  return Number.isFinite(raw) && raw >= min && raw <= max ? raw : null;
}

/** A side panel's width: dragged by the PO, kept between launches. */
export function usePanel(key: string, initial: number, min: number, max: number): Panel {
  const [width, setWidth] = useState(() => stored(key, min, max) ?? initial);
  const resize = (next: number) => {
    const clamped = Math.round(Math.min(max, Math.max(min, next)));
    setWidth(clamped);
    localStorage.setItem(PREFIX + key, String(clamped));
  };
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(`${PREFIX}${key}-collapsed`) === "1");
  const toggle = () => {
    localStorage.setItem(`${PREFIX}${key}-collapsed`, collapsed ? "0" : "1");
    setCollapsed(!collapsed);
  };
  return { width, initial, min, max, resize, collapsed, toggle };
}

interface ResizerProps {
  panel: Panel;
  /** The edge of the panel the handle sits on: dragging away from the panel widens it. */
  edge: "left" | "right";
  label: string;
}

interface RailProps {
  panel: Panel;
  /** Which side of the window the panel is on. */
  side: "left" | "right";
  label: string;
  children: ReactNode;
}

/** What is left of a collapsed panel: a thin strip with the button that brings it back. */
export function Rail({ panel, side, label, children }: RailProps) {
  return (
    <aside className={`flex shrink-0 flex-col items-center border-line ${side === "left" ? "studio-sidebar-rail w-[76px] border-r bg-sidebar pt-[52px]" : "w-10 border-l pt-2"}`} data-tauri-drag-region>
      <button onClick={panel.toggle} aria-label={label} title={label} className="rounded-md p-1.5 text-ink-3 hover:bg-hover hover:text-ink">
        {children}
      </button>
    </aside>
  );
}

/** The button in a right panel's header that folds it. */
export function HidePanel({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="-mr-1 rounded-md p-1 text-ink-3 hover:bg-hover hover:text-ink">
      <PanelRight size={14} />
    </button>
  );
}

/** The drag handle on a panel's edge. Arrow keys resize too; a double click restores the default. */
export function Resizer({ panel, edge, label }: ResizerProps) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const grow = edge === "right" ? 1 : -1;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start.current = { x: e.clientX, width: panel.width };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current) panel.resize(start.current.width + grow * (e.clientX - start.current.x));
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    panel.resize(panel.width + grow * (e.key === "ArrowRight" ? STEP : -STEP));
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={panel.width}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      tabIndex={0}
      title={t("Drag to resize. Double click to reset.")}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
      onDoubleClick={() => panel.resize(panel.initial)}
      onKeyDown={key}
      className={`absolute top-0 bottom-0 z-10 w-[5px] cursor-col-resize outline-none transition-colors hover:bg-primary/40 focus-visible:bg-primary/60 active:bg-primary/60 ${edge === "right" ? "right-0" : "left-0"}`}
    />
  );
}

/** The window's width, kept current as the PO resizes it. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

/** The width of an element, kept current as it resizes. `fallback` until it is measured. */
export function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}
