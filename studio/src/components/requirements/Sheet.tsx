import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const SHEET_BUTTON = "flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-line bg-surface px-3.5 text-[13px] font-medium text-ink hover:border-line-strong disabled:opacity-50";
export const SHEET_PRIMARY = "flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-accent px-4 text-[13px] font-semibold text-on-accent hover:brightness-110 disabled:opacity-60";

interface SheetProps {
  icon: LucideIcon;
  title: string;
  summary: ReactNode;
  width: number;
  children: ReactNode;
}

/** A dialog over the screen: icon, title, one line of context, then the sheet's own content. */
export function Sheet({ icon: Icon, title, summary, width, children }: SheetProps) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/30 p-6">
      <div role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }} className="flex max-h-full w-full flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <header className="flex items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
            <Icon size={20} />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-lg font-semibold text-ink">{title}</h2>
            <p className="text-[12.5px] leading-[18px] text-ink-2">{summary}</p>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

/** The line every sheet ends its body with: what Studio will not do. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-[17px] text-ink-2">{children}</p>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2.5">{children}</div>;
}
