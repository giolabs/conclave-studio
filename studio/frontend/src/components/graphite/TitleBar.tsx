export function graphiteEnabled(): boolean {
  return document.documentElement.dataset.ui === "graphite";
}

export function GraphiteTitleBar({ title, section }: { title: string; section?: string }) {
  return (
    <div className="graphite-titlebar" data-tauri-drag-region data-window-titlebar>
      <span>{title}</span>
      {section && <span className="graphite-section">{section}</span>}
    </div>
  );
}
