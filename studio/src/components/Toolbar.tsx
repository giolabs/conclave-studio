import { Plus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { primary } from "./ui";
import { t } from "../lib/i18n";

/** Opens the search palette (also on ⌘K). */
export function SearchField() {
  return (
    <button onClick={() => window.dispatchEvent(new Event("conclave:search"))} className="flex h-7 w-[200px] shrink-0 items-center gap-1.5 rounded-[9px] bg-hover px-2 text-left text-[12.5px] text-ink-3 hover:text-ink-2">
      <Search size={13} />
      <span className="flex-1">{t("Search")}</span>
      <span className="font-mono text-[10.5px]">⌘K</span>
    </button>
  );
}

export function NewIdea({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className={primary} title={t("Tell the PM bot your idea")}>
      <Plus size={13} />
      {t("New idea")}
    </button>
  );
}

/** The 52px bar on top of every screen: title, mono breadcrumb and the screen's actions. */
export function Toolbar({ title, breadcrumb, children }: { title: string; breadcrumb: string; children?: ReactNode }) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-toolbar px-6" data-tauri-drag-region>
      <h1 className="shrink-0 text-sm font-semibold text-ink">{title}</h1>
      <span className="truncate font-mono text-[11px] text-ink-3">{breadcrumb}</span>
      <span className="flex-1" data-tauri-drag-region />
      <div className="flex items-center gap-3">{children}</div>
    </header>
  );
}
