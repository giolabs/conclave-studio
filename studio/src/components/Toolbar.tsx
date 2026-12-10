import { Plus, Search } from "lucide-react";

export function Toolbar({ title, breadcrumb, onNewIdea }: { title: string; breadcrumb: string; onNewIdea?: () => void }) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-toolbar px-6" data-tauri-drag-region>
      <h1 className="text-sm font-semibold text-ink">{title}</h1>
      <span className="font-mono text-[11px] text-ink-3">{breadcrumb}</span>
      <span className="flex-1" data-tauri-drag-region />
      <div className="flex items-center gap-3">
        <div className="flex h-7 w-[200px] items-center gap-1.5 rounded-[9px] bg-hover px-2 text-[12.5px] text-ink-3">
          <Search size={13} />
          <span className="flex-1">Search</span>
          <span className="text-[10.5px]">⌘K</span>
        </div>
        <button onClick={onNewIdea} disabled={!onNewIdea} className="flex h-7 items-center gap-1.5 rounded-[9px] bg-accent px-[11px] text-[12.5px] font-semibold text-on-accent disabled:opacity-60" title="Tell the PM bot your idea">
          <Plus size={13} />
          New idea
        </button>
      </div>
    </header>
  );
}
