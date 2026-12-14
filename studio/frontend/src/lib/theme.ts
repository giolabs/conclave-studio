// Light or dark. Studio follows the system until the PO picks one; the choice is kept in
// localStorage and applied as `data-theme` on <html>, which tokens.css and styles.css read.
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const KEY = "conclave-studio-theme";
const CHANGE = "conclave-studio-theme-change";
const SYSTEM_SCHEME = "(prefers-color-scheme: dark)";

function stored(): Theme | null {
  const value = localStorage.getItem(KEY);
  return value === "light" || value === "dark" ? value : null;
}

function system(): Theme {
  if (document.documentElement.dataset.ui === "graphite") return "dark";
  return window.matchMedia?.(SYSTEM_SCHEME).matches ? "dark" : "light";
}

/** Apply the PO's choice, if there is one. Called once before the first render. */
export function applyStoredTheme(fallback?: Theme): void {
  const theme = stored() ?? fallback;
  if (theme) document.documentElement.dataset.theme = theme;
}

function activeTheme(): Theme {
  return stored() ?? system();
}

function subscribe(onChange: () => void): () => void {
  const preference = window.matchMedia?.(SYSTEM_SCHEME);
  preference?.addEventListener("change", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    preference?.removeEventListener("change", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

/** The theme on screen and a way to switch to the other one. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, activeTheme);
  const toggle = () => {
    const next: Theme = activeTheme() === "dark" ? "light" : "dark";
    localStorage.setItem(KEY, next);
    document.documentElement.dataset.theme = next;
    window.dispatchEvent(new Event(CHANGE));
  };
  return [theme, toggle];
}
