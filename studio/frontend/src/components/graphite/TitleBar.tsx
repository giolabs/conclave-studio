import type { ReactNode } from "react";

export function graphiteEnabled(): boolean {
  return document.documentElement.dataset.ui === "graphite";
}

export function GraphiteTitleBar({ title, section, actions }: { title: string; section?: string; actions?: ReactNode }) {
  return (
    <div className="graphite-titlebar" data-tauri-drag-region data-window-titlebar>
      <span>{title}</span>
      {actions ?? (section && <span className="graphite-section">{section}</span>)}
    </div>
  );
}
