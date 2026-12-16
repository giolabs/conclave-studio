// Toasts in the corner of the window and the bell with the notification center
// ("Next step · Team board" and "Notifications · Center" frames of conclave-studio.pen).
import { Bell, Bot, FileText, Inbox, Monitor, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useApi } from "../../lib/api";
import { ago } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Target } from "../../lib/nextSteps";
import type { Notice, NoticeKind } from "../../lib/notices";
import { type Notices, useNoticesContext } from "../../lib/useNotices";
import { Avatar } from "../Avatar";
import { Pill } from "../shared";

const KIND: Record<NoticeKind, [string, "needs-po" | "ok" | "bad"]> = {
  needs_you: [t("Needs you"), "needs-po"],
  finished: [t("Finished"), "ok"],
  error: [t("Error"), "bad"],
};

/** Where clicking the notice goes, in the PO's words. */
function targetLabel(target: Target): [typeof Inbox, string] {
  if ("document" in target) return [FileText, target.document];
  if ("bot" in target) return [Bot, t("Bot detail")];
  return [Inbox, t("Decision inbox")];
}

function Toast({ notice, notices, now, onError }: { notice: Notice; notices: Notices; now: number; onError: (e: string) => void }) {
  const api = useApi();
  const [label, tone] = KIND[notice.kind];
  const answer = (ok: boolean) => {
    if (!notice.approval) return;
    api.approve(notice.from, notice.approval.requestId, ok).then(() => notices.close(notice), (e: unknown) => onError(String(e)));
  };
  return (
    <div role="status" data-testid={`toast-${notice.id}`} onClick={() => notices.open(notice)} className="pointer-events-auto flex w-[360px] cursor-pointer gap-2.5 rounded-xl border border-line-strong bg-surface p-3 shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none">
      <Avatar role={notice.from} size={26} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <Pill tone={tone}>{label}</Pill>
          <span className="flex-1" />
          <span className="text-2xs text-ink-3">{ago(notice.at, now)}</span>
          <button aria-label={t("Close")} onClick={(e) => (e.stopPropagation(), notices.close(notice))} className="text-ink-3 hover:text-ink">
            <X size={12} />
          </button>
        </div>
        <p className="text-sm font-semibold text-ink">{notice.title}</p>
        {notice.body && <p className="line-clamp-2 text-xs text-ink-2">{notice.body}</p>}
        {notice.approval && (
          <div className="flex gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" onClick={() => answer(true)}>{t("Approve")}</Button>
            <Button size="xs" variant="outline" onClick={() => answer(false)}>{t("Deny")}</Button>
            <Button size="xs" variant="outline" onClick={() => notices.open(notice)}>{t("Open inbox")}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The toasts, bottom right, over every screen. */
export function NoticeToasts({ onError }: { onError: (e: string) => void }) {
  const notices = useNoticesContext();
  if (!notices?.toasts.length) return null;
  return (
    <div aria-label={t("Notifications")} className="pointer-events-none absolute right-5 bottom-5 z-40 flex flex-col-reverse gap-2.5">
      {notices.toasts.map((n) => (
        <Toast key={n.id} notice={n} notices={notices} now={notices.now} onError={onError} />
      ))}
    </div>
  );
}

type Filter = "you" | "finished" | "all";

const FILTERS: Record<Filter, (n: Notice) => boolean> = {
  you: (n) => n.kind === "needs_you",
  finished: (n) => n.kind !== "needs_you",
  all: () => true,
};

function Row({ notice, now, onOpen }: { notice: Notice; now: number; onOpen: () => void }) {
  const [Icon, where] = targetLabel(notice.target);
  return (
    <li>
      <button onClick={onOpen} className={`flex w-full gap-2.5 border-t border-line px-3.5 py-2.5 text-left hover:bg-hover ${notice.read ? "" : "bg-primary-soft/60"}`}>
        <Avatar role={notice.from} size={26} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            <span className={`truncate text-sm font-semibold ${notice.kind === "error" ? "text-bad" : "text-ink"}`}>{notice.title}</span>
            <span className="flex-1" />
            <span className="shrink-0 text-2xs text-ink-3">{ago(notice.at, now)}</span>
            {!notice.read && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-primary" />}
          </span>
          {notice.body && <span className="line-clamp-2 text-xs text-ink-2">{notice.body}</span>}
          <span className="flex items-center gap-1 pt-0.5 text-2xs font-medium text-primary-text">
            <Icon size={11} />
            {where}
          </span>
        </span>
      </button>
    </li>
  );
}

function Center({ notices, now, onPick }: { notices: Notices; now: number; onPick: () => void }) {
  const forYou = notices.all.filter((n) => n.kind === "needs_you" && !n.read).length;
  const [filter, setFilter] = useState<Filter>(forYou ? "you" : "all");
  const shown = notices.all.filter(FILTERS[filter]);
  const tabs: [Filter, string][] = [["you", forYou ? t("For you · {0}", forYou) : t("For you")], ["finished", t("Finished")], ["all", t("All")]];
  return (
    <>
      <div className="flex items-center gap-2 px-3.5 pt-3 pb-2">
        <span className="text-sm font-semibold text-ink">{t("Notifications")}</span>
        {notices.unread > 0 && <Pill tone="needs-po">{t("{0} new", notices.unread)}</Pill>}
        <span className="flex-1" />
        <button type="button" onClick={notices.readAll} disabled={!notices.unread} className="min-h-7 rounded-md px-1.5 text-xs font-medium text-primary-text hover:bg-hover disabled:text-ink-3">{t("Mark all read")}</button>
      </div>
      <div role="tablist" className="flex gap-1.5 px-3.5 pb-2.5">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={filter === id} onClick={() => setFilter(id)} className={`rounded-md px-2 py-0.5 text-xs ${filter === id ? "bg-primary-soft font-semibold text-primary-text" : "bg-hover text-ink-2"}`}>
            {label}
          </button>
        ))}
      </div>
      <ul className="max-h-[420px] overflow-y-auto">
        {shown.map((n) => (
          <Row key={n.id} notice={n} now={now} onOpen={() => (notices.open(n), onPick())} />
        ))}
        {!shown.length && <li className="border-t border-line px-3.5 py-6 text-center text-xs text-ink-3">{t("Nothing here yet. Bots that finish or need you show up here.")}</li>}
      </ul>
      <label className="flex items-center gap-2 border-t border-line px-3.5 py-2.5 text-xs text-ink-2">
        <Monitor size={12} className="text-ink-3" />
        <span className="flex-1">{t("macOS notifications when Studio is in the background")}</span>
        <input type="checkbox" checked={notices.native} onChange={(e) => notices.setNative(e.target.checked)} />
      </label>
    </>
  );
}

/** The bell in the toolbar: unread count, and the notification center when clicked. */
export function NoticeBell() {
  const notices = useNoticesContext();
  const [open, setOpen] = useState(false);
  if (!notices) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label={t("Notifications")} data-testid="notice-bell" className="relative flex h-7 w-7 items-center justify-center rounded-lg bg-hover text-ink-2 hover:text-ink aria-expanded:bg-primary-soft">
        <Bell size={14} />
        {notices.unread > 0 && (
          <span data-testid="notice-count" className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-needs-po px-1 text-[10px] font-bold text-white">
            {notices.unread > 9 ? "9+" : notices.unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" className="studio-notice-center w-[380px] gap-0 overflow-hidden rounded-xl border border-line-strong p-0 shadow-lg ring-0">
        <Center notices={notices} now={notices.now} onPick={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
