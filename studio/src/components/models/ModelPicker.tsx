// The model menu of the Models screen: Claude Code aliases, then the models Codex offers.
// Picking a Codex model moves the bot to Codex, and a Claude model moves it back.
import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CLAUDE_MODELS, type CodexModel, modelName } from "../../lib/models";
import type { Runtime } from "../../lib/types";
import { t } from "../../lib/i18n";

interface Item {
  model: string;
  runtime: Runtime;
  name: string;
  about: string;
}

function items(codex: CodexModel[] | null): Item[] {
  const claude = CLAUDE_MODELS.map((m) => ({ model: m.alias, runtime: "claude" as const, name: m.name, about: m.about }));
  const theirs = (codex ?? []).map((m) => ({ model: m.model, runtime: "codex" as const, name: m.display_name || m.model, about: m.description }));
  return [...claude, ...theirs];
}

function Group({ title, note, list, value, onPick }: { title: string; note?: string; list: Item[]; value: string | null; onPick: (i: Item) => void }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col py-1">
      <div className="flex items-baseline gap-2 px-3 py-1 text-[10.5px] font-semibold tracking-wide text-ink-3">
        <span>{title}</span>
        {note && <span className="font-normal tracking-normal">{note}</span>}
      </div>
      {list.map((i) => (
        <button key={i.model} role="menuitemradio" aria-checked={i.model === value} onClick={() => onPick(i)} className={`flex items-start gap-2 px-3 py-1.5 text-left hover:bg-hover ${i.model === value ? "bg-accent-soft" : ""}`}>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="flex items-baseline gap-2">
              <span className="text-[12.5px] font-medium text-ink">{i.name}</span>
              <span className="font-mono text-[10.5px] text-ink-3">{i.model}</span>
            </span>
            <span className="truncate text-[11px] text-ink-2">{i.about}</span>
          </span>
          {i.model === value && <Check size={13} className="mt-0.5 text-accent" />}
        </button>
      ))}
    </div>
  );
}

export interface ModelPickerProps {
  label: string;
  value: string | null;
  runtime: Runtime;
  codex: CodexModel[] | null;
  /** Why Codex models are missing, when they could not be read. */
  codexError?: string | null;
  disabled?: boolean;
  /** Shown after the name: "(team)". */
  suffix?: string;
  /** The usage guard changed this model. */
  guarded?: boolean;
  onPick: (model: string, runtime: Runtime) => void;
}

export function ModelPicker({ label, value, runtime, codex, codexError, disabled, suffix, guarded, onPick }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const q = query.trim().toLowerCase();
  const shown = items(codex).filter((i) => !q || `${i.name} ${i.model} ${i.about}`.toLowerCase().includes(q));
  const pick = (i: Item) => {
    setOpen(false);
    setQuery("");
    onPick(i.model, i.runtime);
  };
  const name = modelName(value, codex);
  return (
    <div ref={box} className="relative">
      <button aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)} className={`flex h-7 w-[168px] items-center gap-1.5 rounded-[9px] border px-2.5 text-left text-[12px] disabled:opacity-60 ${guarded ? "border-needs-po bg-needs-po-soft text-ink" : "border-line bg-surface text-ink"}`}>
        <span className="min-w-0 flex-1 truncate">{suffix ? `${name} ${suffix}` : name}</span>
        {!disabled && <ChevronDown size={12} className="text-ink-3" />}
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute top-8 left-0 z-20 flex w-[320px] flex-col rounded-xl border border-line bg-surface shadow-lg">
          <label className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Search size={12} className="text-ink-3" />
            <input autoFocus aria-label={t("Search models")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search models")} className="min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-ink-3" />
          </label>
          <div className="max-h-[320px] overflow-y-auto">
            <Group title={t("CLAUDE CODE")} list={shown.filter((i) => i.runtime === "claude")} value={runtime === "claude" ? value : null} onPick={pick} />
            <Group title={t("CODEX")} note={runtime === "codex" ? undefined : t("switches this bot to Codex")} list={shown.filter((i) => i.runtime === "codex")} value={runtime === "codex" ? value : null} onPick={pick} />
            {codex === null && <p className="px-3 pb-2 text-[11px] text-ink-3">{codexError ? t("Codex models are not available: {0}", codexError) : t("Reading Codex models…")}</p>}
          </div>
          <p className="border-t border-line px-3 py-2 text-[11px] text-ink-2">{t("Claude Code aliases follow the newest version of each model.")}</p>
        </div>
      )}
    </div>
  );
}
