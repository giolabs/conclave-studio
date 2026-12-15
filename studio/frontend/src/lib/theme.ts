// The local choice drives Graphite's palette and the shared theme tokens.
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const KEY = "conclave-studio-theme";
const CHANGE = "conclave-studio-theme-change";
const SYSTEM_SCHEME = "(prefers-color-scheme: dark)";

function stored(): ThemePreference | null {
  const value = localStorage.getItem(KEY);
  return value === "light" || value === "dark" || value === "system" ? value : null;
}

function system(): Theme {
  return window.matchMedia?.(SYSTEM_SCHEME).matches ? "dark" : "light";
}

function preference(): ThemePreference {
  return stored() ?? (document.documentElement.dataset.ui === "graphite" ? "dark" : "system");
}

function activeTheme(): Theme {
  const choice = preference();
  return choice === "system" ? system() : choice;
}

/** Apply the PO's choice, if there is one. Called once before the first render. */
export function applyStoredTheme(fallback?: Theme): void {
  const choice = stored();
  const theme = choice === "system" ? system() : choice ?? fallback;
  if (theme) document.documentElement.dataset.theme = theme;
}

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia?.(SYSTEM_SCHEME);
  const systemChanged = () => {
    if (stored() === "system") document.documentElement.dataset.theme = system();
    onChange();
  };
  media?.addEventListener("change", systemChanged);
  window.addEventListener(CHANGE, onChange);
  return () => {
    media?.removeEventListener("change", systemChanged);
    window.removeEventListener(CHANGE, onChange);
  };
}

export function setThemePreference(choice: ThemePreference): void {
  localStorage.setItem(KEY, choice);
  document.documentElement.dataset.theme = activeTheme();
  window.dispatchEvent(new Event(CHANGE));
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, preference);
}

/** The theme on screen and a way to switch to the other one. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, activeTheme);
  return [theme, () => setThemePreference(activeTheme() === "dark" ? "light" : "dark")];
}
