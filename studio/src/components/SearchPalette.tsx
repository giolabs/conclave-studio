// ⌘K: full-text search over the repo's markdown. Enter or a click opens the document.
import { statusName } from "../lib/format";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useApi } from "../lib/api";
import type { SearchHit } from "../lib/types";
import { statusTone } from "./DocumentsScreen";
import { Pill } from "./ui";
import { t } from "../lib/i18n";

/** Any toolbar's search field asks for the palette with this window event. */
export const OPEN_SEARCH = "conclave:search";

function Hit({ hit, active, onPick }: { hit: SearchHit; active: boolean; onPick: () => void }) {
  return (
    <li role="option" aria-selected={active}>
      <button onClick={onPick} disabled={!hit.id} title={hit.id ? undefined : t("Not a conclave document")} className={`flex w-full flex-col gap-0.5 px-4 py-2 text-left ${active ? "bg-accent-soft" : "hover:bg-hover"}`}>
        <span className="flex items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-ink">{hit.id ?? hit.path}</span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">{hit.title}</span>
          {hit.kind && hit.status && (
            <Pill tone={statusTone(hit.kind, hit.status)}>
              <span className="capitalize">{statusName(hit.status)}</span>
            </Pill>
          )}
        </span>
        <span className="truncate text-[11.5px] text-ink-2">{hit.snippet}</span>
      </button>
    </li>
  );
}

export function SearchPalette({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const api = useApi();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    // Wait for a pause in typing, and drop an answer that a newer query overtook.
    let stale = false;
    const timer = setTimeout(() => {
      api.search(q).then((h) => {
        if (stale) return;
        setHits(h);
        setActive(0);
      }, (e: unknown) => setError(String(e)));
    }, 120);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [api, query]);
  const pick = (hit: SearchHit | undefined) => {
    if (!hit?.id) return;
    onOpen(hit.id);
    onClose();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    if (e.key === "Enter") pick(hits[active]);
    if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, hits.length - 1));
    if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
  };
  return (
    <div className="absolute inset-0 z-20 flex justify-center bg-black/25 pt-[120px]" onClick={onClose}>
      <div role="dialog" aria-label={t("Search")} onClick={(e) => e.stopPropagation()} className="flex max-h-[460px] w-[560px] flex-col self-start overflow-hidden rounded-xl border border-line-strong bg-window shadow-2xl">
        <label className="flex h-11 shrink-0 items-center gap-2.5 border-b border-line px-4 text-ink-3">
          <Search size={14} />
          <input autoFocus aria-label={t("Search documents")} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey} placeholder={t("Search ADRs, specs, ideas and notes")} className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3" />
          <span className="font-mono text-[10.5px]">esc</span>
        </label>
        {error && <p role="alert" className="px-4 py-2 text-xs text-bad">{error}</p>}
        <ul role="listbox" aria-label={t("Results")} className="min-h-0 overflow-y-auto">
          {hits.map((h, i) => (
            <Hit key={h.path} hit={h} active={i === active} onPick={() => pick(h)} />
          ))}
        </ul>
        {query.trim().length >= 2 && hits.length === 0 && !error && <p className="px-4 py-3 text-xs text-ink-3">{t("No matches.")}</p>}
      </div>
    </div>
  );
}
