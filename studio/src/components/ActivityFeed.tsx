import { CornerDownLeft } from "lucide-react";
import { ROLES, activityVerb, ago } from "../lib/format";
import type { Activity } from "../lib/types";
import { Avatar } from "./Avatar";

function FeedItem({ item, now }: { item: Activity; now: number }) {
  const h = item.handoff;
  const toYou = h.to === "po" && h.stage !== "done";
  return (
    <li className="flex gap-[9px] border-b border-line px-4 py-2">
      <Avatar role={h.from} />
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <div className="flex items-center">
          <span className="flex-1 text-xs font-semibold text-ink">{ROLES[h.from].name}</span>
          <span className="font-mono text-[10.5px] text-ink-3">{ago(h.at_ms, now)}</span>
        </div>
        <p className={`text-xs ${toYou ? "text-needs-po" : "text-ink-2"}`}>{activityVerb(item)}</p>
        <div className="flex items-center gap-1.5">
          <span className="rounded bg-hover px-[5px] py-px font-mono text-[10.5px] text-ink">{h.artifact}</span>
          <span className="truncate text-[11.5px] text-ink-2">{item.title}</span>
        </div>
      </div>
    </li>
  );
}

export function ActivityFeed({ activity, now }: { activity: Activity[]; now: number }) {
  return (
    <aside aria-label="Activity" className="flex w-[292px] shrink-0 flex-col border-l border-line">
      <header className="flex h-11 items-center gap-2 px-4">
        <h2 className="flex-1 text-[13px] font-semibold">Activity</h2>
        <span className="h-[7px] w-[7px] rounded-full bg-ok" />
        <span className="text-[11px] text-ink-2">Live</span>
      </header>
      {activity.length === 0 ? (
        <p className="px-4 py-6 text-xs text-ink-3">No handoffs yet. They show up here as the team works.</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {activity.map((a) => (
            <FeedItem key={`${a.handoff.artifact}-${a.handoff.at_ms}`} item={a} now={now} />
          ))}
        </ul>
      )}
      <div className="flex-1" />
      <div className="border-t border-line px-4 py-3">
        <label className="flex h-8 items-center gap-2 rounded-[10px] border border-line bg-subtle px-2.5 text-[12.5px] text-ink-3" title="The PM bot takes requests once bot runs land">
          <input disabled className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3" placeholder="Tell the team what to do next…" />
          <CornerDownLeft size={13} />
        </label>
      </div>
    </aside>
  );
}
