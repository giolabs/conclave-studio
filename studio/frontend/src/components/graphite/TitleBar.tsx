import type { ReactNode } from "react";
import { ThemeToggle } from "../ThemeToggle";

export function graphiteEnabled(): boolean {
  return document.documentElement.dataset.ui === "graphite";
}

export function GraphiteTitleBar({ title, section, actions, themeControl }: { title: string; section?: string; actions?: ReactNode; themeControl?: boolean }) {
  return (
    <div className="graphite-titlebar" data-tauri-drag-region data-window-titlebar>
      <span>{title}</span>
      {actions ?? ((section || themeControl) && (
        <div className="graphite-section graphite-titlebar-controls">
          {section && <span>{section}</span>}
          {themeControl && <ThemeToggle />}
        </div>
      ))}
    </div>
  );
}
