import { Plus, Search } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

import { t } from "../lib/i18n";
import { graphiteEnabled } from "./graphite/TitleBar";
import { NoticeBell } from "./notify/Notifications";

/** Opens the search palette (also on ⌘K). */
export function SearchField() {
  return (
    <button data-tour="search" onClick={() => window.dispatchEvent(new Event("conclave:search"))} className="flex h-7 w-[200px] shrink-0 items-center gap-1.5 rounded-lg bg-hover px-2 text-left text-sm text-ink-3 hover:text-ink-2">
      <Search size={13} />
      <span className="flex-1">{t("Search")}</span>
      <span className="font-mono text-2xs">⌘K</span>
    </button>
  );
}

export function NewIdea({ onClick }: { onClick: () => void }) {
  return (
    <Button data-tour="new-idea" size="sm" onClick={onClick} title={t("Tell the PM bot your idea")}>
      <Plus size={13} />
      {t("New idea")}
    </Button>
  );
}

/** The 52px bar on top of every screen: title, mono breadcrumb and the screen's actions. */
export function Toolbar({ title, breadcrumb, description, children }: { title: string; breadcrumb: string; description?: string; children?: ReactNode }) {
  return (
    <header className="studio-toolbar flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-toolbar px-6" data-tauri-drag-region data-window-titlebar>
      {description && graphiteEnabled() ? (
        <div className="studio-page-heading min-w-0">
          <p className="truncate font-mono text-2xs text-ink-2">{breadcrumb}</p>
          <h1 className="font-semibold text-ink">{title}</h1>
          <p className="text-sm text-ink-2">{description}</p>
        </div>
      ) : (
        <>
          <h1 className="shrink-0 text-sm font-semibold text-ink">{title}</h1>
          <span className="truncate font-mono text-2xs text-ink-3">{breadcrumb}</span>
        </>
      )}
      <span className="flex-1" data-tauri-drag-region />
      <div className="flex items-center gap-3">
        {children}
        <NoticeBell />
      </div>
    </header>
  );
}
