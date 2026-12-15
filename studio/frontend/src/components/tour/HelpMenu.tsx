import { BookOpen, Circle, CircleCheck, Compass, Keyboard, LifeBuoy, RefreshCw, ScrollText } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "../../lib/i18n";
import { CHAPTERS, STOPS, chapterDone, openGuide, readProgress, startTour } from "../../lib/tour";
import { requestUpdateCheck } from "../../lib/update";
import { APP_VERSION } from "../../lib/version";
import { graphiteEnabled } from "../graphite/TitleBar";


function Item({ icon, label, hint, subtitle, strong, onClick }: { icon: ReactNode; label: string; hint?: string; subtitle?: string; strong?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] ${strong ? "bg-primary-soft font-semibold text-primary" : "text-ink hover:bg-hover"}`}>
      <span className={strong ? "text-primary" : "text-ink-2"}>{icon}</span>
      <span className="min-w-0 flex-1">{label}{subtitle && <small className="studio-help-progress">{subtitle}</small>}</span>
      {hint && <span className="text-2xs font-normal text-ink-3">{hint}</span>}
    </button>
  );
}

/** Help in the sidebar footer (⌘?): the tour, its chapters, the guide, shortcuts, logs and the update check. */
export function HelpMenu({ onLogs, onShortcuts }: { onLogs: () => void; onShortcuts?: () => void }) {
  const graphite = graphiteEnabled();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && (e.key === "?" || (e.shiftKey && e.key === "/"))) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const seen = open ? readProgress().seen : [];
  const resume = STOPS.findIndex((_, index) => !seen.includes(index));
  const started = graphite && seen.length > 0 && resume >= 0;
  const navigate = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const offset = event.key === "ArrowDown" ? 1 : -1;
    const next = current < 0 ? offset === 1 ? 0 : items.length - 1 : (current + offset + items.length) % items.length;
    event.preventDefault();
    items[next]?.focus();
  };
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger ref={trigger} className="studio-help-trigger flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-ink hover:bg-hover aria-expanded:bg-hover">
        <LifeBuoy size={15} className="studio-help-classic-icon text-ink-2" /><BookOpen size={15} className="studio-help-graphite-icon text-ink-2" />
        <span className="flex-1">{t("Help")}</span>
        {!graphite && <span className="font-mono text-2xs text-ink-3">⌘?</span>}
      </PopoverTrigger>
      <PopoverContent side="top" align="start" aria-label={t("Help")} finalFocus={trigger} onKeyDown={graphite ? navigate : undefined}
        className={graphite ? "studio-help-popover" : "w-[320px] gap-0.5 rounded-xl border border-line-strong p-1.5 shadow-lg ring-0"}>
        {graphite && <header className="studio-help-heading"><strong>{t("Help")}</strong><kbd>⌘?</kbd></header>}
        <Item icon={<Compass size={15} />} label={t("Take the tour")}
          hint={started ? `${seen.length}/${STOPS.length}` : t("{0} stops", STOPS.length)}
          subtitle={started ? t("In progress · step {0} of {1}", resume + 1, STOPS.length) : undefined}
          strong onClick={pick(() => startTour(started ? resume : 0))} />
        <div className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">{t("Jump to a stop")}</div>
        <ul aria-label={t("Tour chapters")}>
          {CHAPTERS.map((c) => {
            const done = chapterDone(seen, c);
            const active = started && resume >= c.first && resume <= c.last;
            return (
              <li key={c.name} data-chapter-state={done ? "seen" : active ? "current" : undefined}>
                <button onClick={pick(() => startTour(c.first))} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-ink hover:bg-hover">
                  {done ? <CircleCheck size={14} className="text-ok" aria-label={t("Seen")} /> : <Circle size={14} className="text-ink-3" />}
                  <span className="flex-1">{c.name}</span>
                  <span className="font-mono text-2xs text-ink-3">
                    {c.first + 1}–{c.last + 1}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="my-1 h-px bg-line" />
        <Item icon={<BookOpen size={15} />} label={t("Instruction manual")} onClick={pick(() => openGuide())} />
        <Item icon={<Keyboard size={15} />} label={t("Keyboard shortcuts")} onClick={pick(onShortcuts ?? (() => openGuide("keyboard-shortcuts")))} />
        <Item icon={<ScrollText size={15} />} label={t("Open logs")} onClick={pick(onLogs)} />
        <div className="my-1 h-px bg-line" />
        <Item icon={<RefreshCw size={15} />} label={t("Check for updates…")} hint={t("Version {0}", APP_VERSION)} onClick={pick(requestUpdateCheck)} />
        {graphite && <footer className="studio-help-keys">
          <span><kbd>↑↓</kbd> {t("move")}</span><span><kbd>Enter</kbd> {t("open")}</span><span><kbd>Esc</kbd> {t("close")}</span>
        </footer>}
      </PopoverContent>
    </Popover>
  );
}
