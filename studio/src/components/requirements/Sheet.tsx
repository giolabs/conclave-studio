import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

interface SheetProps {
  icon: LucideIcon;
  title: string;
  summary: ReactNode;
  width: number;
  /** Escape or a click outside calls it; without it the sheet stays until one of its buttons. */
  onDismiss?: () => void;
  children: ReactNode;
}

/** A dialog over the screen: icon, title, one line of context, then the sheet's own content. */
export function Sheet({ icon: Icon, title, summary, width, onDismiss, children }: SheetProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onDismiss?.()}>
      <DialogContent showCloseButton={false} style={{ maxWidth: width }} className="flex max-h-[calc(100%-3rem)] w-full flex-col gap-5 overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-lg ring-0 sm:max-w-none">
        <header className="flex items-center gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
            <Icon size={18} />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <DialogTitle className="text-lg leading-tight font-semibold text-ink">{title}</DialogTitle>
            <DialogDescription className="text-sm text-ink-2">{summary}</DialogDescription>
          </div>
        </header>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** The line every sheet ends its body with: what Studio will not do. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-[17px] text-ink-2">{children}</p>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2.5">{children}</div>;
}
