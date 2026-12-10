import { ChevronDown, CornerDownLeft } from "lucide-react";
import { useState } from "react";
import type { Bots } from "../lib/bots";
import { ROLES, activityVerb, ago } from "../lib/format";
import { useReducedMotion } from "../lib/motion";
import type { Activity, Role } from "../lib/types";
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

/**
 * What a bot is writing right now. Streams as it is written; with Reduce Motion it shows the
 * message only once it is complete.
 */
function LiveItem({ role, text, streaming }: { role: Role; text: string; streaming: boolean }) {
  return (
    <li data-testid={`live-${role}`} className="flex gap-[9px] border-b border-line bg-accent-soft/40 px-4 py-2">
      <Avatar role={role} status={streaming ? "thinking" : undefined} />
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="text-xs font-semibold text-ink">{ROLES[role].name}</span>
        <p className={`text-xs whitespace-pre-wrap text-ink-2 ${streaming ? "caret" : ""}`}>{text}</p>
      </div>
    </li>
  );
}

function liveItems(bots: Bots, reduced: boolean): { role: Role; text: string; streaming: boolean }[] {
  return (Object.entries(bots) as [Role, NonNullable<Bots[Role]>][])
    .map(([role, b]) => (b.streaming && !reduced ? { role, text: b.streaming, streaming: true } : { role, text: b.lastText ?? "", streaming: false }))
    .filter((i) => i.text);
}

/** The PO's words to the PM bot, which writes them up as an idea. */
function Composer({ onSend }: { onSend?: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = () => {
    const t = text.trim();
    if (!t || !onSend) return;
    onSend(t).then(() => setText(""), (e: unknown) => setError(String(e)));
  };
  return (
    <div className="mt-auto border-t border-line px-4 py-3">
      {error && <p role="alert" className="pb-1.5 text-[11px] text-bad">{error}</p>}
      <label className="flex h-8 items-center gap-2 rounded-[10px] border border-line bg-subtle px-2.5 text-[12.5px] text-ink-3 focus-within:border-accent">
        <input
          id="composer"
          aria-label="Message to the PM bot"
          disabled={!onSend}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
          placeholder="Tell the team what to do next…"
        />
        <CornerDownLeft size={13} />
      </label>
    </div>
  );
}

/** How many handoffs the feed shows before "Show earlier events". */
const RECENT = 8;

export function ActivityFeed({ activity, now, bots = {}, onSend }: { activity: Activity[]; now: number; bots?: Bots; onSend?: (text: string) => Promise<void> }) {
  const reduced = useReducedMotion();
  const live = liveItems(bots, reduced);
  const [all, setAll] = useState(false);
  const shown = all ? activity : activity.slice(0, RECENT);
  return (
    <aside aria-label="Activity" className="flex w-[292px] shrink-0 flex-col border-l border-line">
      <header className="flex h-11 items-center gap-2 px-4">
        <h2 className="flex-1 text-[13px] font-semibold">Activity</h2>
        <span className="h-[7px] w-[7px] rounded-full bg-ok" />
        <span className="text-[11px] text-ink-2">Live</span>
      </header>
      {live.length > 0 && (
        <ul aria-label="Live">
          {live.map((i) => (
            <LiveItem key={i.role} {...i} />
          ))}
        </ul>
      )}
      {activity.length === 0 ? (
        <p className="px-4 py-6 text-xs text-ink-3">No handoffs yet. They show up here as the team works.</p>
      ) : (
        <ul className="min-h-0 overflow-y-auto">
          {shown.map((a) => (
            <FeedItem key={`${a.handoff.artifact}-${a.handoff.at_ms}`} item={a} now={now} />
          ))}
        </ul>
      )}
      {shown.length < activity.length && (
        <button onClick={() => setAll(true)} className="flex items-center gap-1.5 px-4 py-2.5 text-[11.5px] font-medium text-ink-2 hover:text-ink">
          <ChevronDown size={12} /> Show {activity.length - shown.length} earlier events
        </button>
      )}
      <Composer onSend={onSend} />
    </aside>
  );
}
