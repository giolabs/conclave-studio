import { LoaderCircle } from "lucide-react";
import { t } from "../lib/i18n";

/** Covers the window while a repository is read: a large one takes a moment. */
export function Opening({ name }: { name: string | null }) {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-window/90" data-tauri-drag-region>
      <LoaderCircle size={22} className="text-primary motion-safe:animate-spin" />
      <p className="text-sm font-semibold">{name ? t("Opening {0}…", name) : t("Opening…")}</p>
      <p className="text-xs text-ink-2">{t("Reading its documents and the handoff log.")}</p>
    </div>
  );
}
