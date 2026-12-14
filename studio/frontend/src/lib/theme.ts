// Light or dark. Studio follows the system until the PO picks one; the choice is kept in
// localStorage and applied as `data-theme` on <html>, which tokens.css and styles.css read.
import { useState } from "react";

export type Theme = "light" | "dark";

const KEY = "conclave-studio-theme";

function stored(): Theme | null {
  const value = localStorage.getItem(KEY);
  return value === "light" || value === "dark" ? value : null;
}

function system(): Theme {
  if (document.documentElement.dataset.ui === "graphite") return "dark";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Apply the PO's choice, if there is one. Called once before the first render. */
export function applyStoredTheme(fallback?: Theme): void {
  const theme = stored() ?? fallback;
  if (theme) document.documentElement.dataset.theme = theme;
}

/** The theme on screen and a way to switch to the other one. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => stored() ?? system());
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    localStorage.setItem(KEY, next);
    document.documentElement.dataset.theme = next;
    setTheme(next);
  };
  return [theme, toggle];
}
