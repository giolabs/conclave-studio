import { BookOpen, Circle, CircleCheck, Compass, Keyboard, LifeBuoy, RefreshCw, ScrollText } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t } from "../../lib/i18n";
import { CHAPTERS, STOPS, chapterDone, openGuide, readProgress, startTour } from "../../lib/tour";
import { requestUpdateCheck } from "../../lib/update";
import { APP_VERSION } from "../../lib/version";


function Item({ icon, label, hint, strong, onClick }: { icon: ReactNode; label: string; hint?: string; strong?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] ${strong ? "bg-primary-soft font-semibold text-primary" : "text-ink hover:bg-hover"}`}>
      <span className={strong ? "text-primary" : "text-ink-2"}>{icon}</span>
      <span className="flex-1">{label}</span>
      {hint && <span className="text-2xs font-normal text-ink-3">{hint}</span>}
    </button>
  );
}

/** Help in the sidebar footer (⌘?): the tour, its chapters, the guide, shortcuts, logs and the update check. */
export function HelpMenu({ onLogs }: { onLogs: () => void }) {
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
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="studio-help-trigger flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-ink hover:bg-hover aria-expanded:bg-hover">
        <LifeBuoy size={15} className="studio-help-classic-icon text-ink-2" /><BookOpen size={15} className="studio-help-graphite-icon text-ink-2" />
        <span className="flex-1">{t("Help")}</span>
        <span className="studio-help-shortcut font-mono text-2xs text-ink-3">⌘?</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[320px] gap-0.5 rounded-xl border border-line-strong p-1.5 shadow-lg ring-0">
        <Item icon={<Compass size={15} />} label={t("Take the tour")} hint={t("{0} stops", STOPS.length)} strong onClick={pick(() => startTour(0))} />
        <div className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold tracking-wide text-ink-3 uppercase">{t("Jump to a stop")}</div>
        <ul aria-label={t("Tour chapters")}>
          {CHAPTERS.map((c) => {
            const done = chapterDone(seen, c);
            return (
              <li key={c.name}>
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
        <Item icon={<BookOpen size={15} />} label={t("Developer guide")} onClick={pick(() => openGuide())} />
        <Item icon={<Keyboard size={15} />} label={t("Keyboard shortcuts")} onClick={pick(() => openGuide("keyboard-shortcuts"))} />
        <Item icon={<ScrollText size={15} />} label={t("Open logs")} onClick={pick(onLogs)} />
        <div className="my-1 h-px bg-line" />
        <Item icon={<RefreshCw size={15} />} label={t("Check for updates…")} hint={t("Version {0}", APP_VERSION)} onClick={pick(requestUpdateCheck)} />
      </PopoverContent>
    </Popover>
  );
}
