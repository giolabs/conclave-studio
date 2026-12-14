import { HidePanel, Rail, Resizer, usePanel } from "../lib/resize";
import { ChevronDown, CornerDownLeft, PanelRight } from "lucide-react";
import { useState } from "react";
import { type Bots, statusLabel } from "../lib/bots";
import { ROLES, activityVerb, ago } from "../lib/format";
import type { HistoryEntry } from "../lib/history";
import { useReducedMotion } from "../lib/motion";
import type { Activity, Role } from "../lib/types";
import { Avatar } from "./Avatar";
import { BotText } from "./shared";
import { plural, t } from "../lib/i18n";

function FeedItem({ item, now }: { item: Activity; now: number }) {
  const h = item.handoff;
  const toYou = h.to === "po" && h.stage !== "done";
  return (
    <li className="flex gap-[9px] border-b border-line px-4 py-2">
      <Avatar role={h.from} />
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <div className="flex items-center">
          <span className="flex-1 text-xs font-semibold text-ink">{ROLES[h.from].name}</span>
          <span className="font-mono text-2xs text-ink-3">{ago(h.at_ms, now)}</span>
        </div>
        <p className={`text-xs ${toYou ? "text-needs-po" : "text-ink-2"}`}>{activityVerb(item)}</p>
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 whitespace-nowrap rounded bg-hover px-[5px] py-px font-mono text-2xs text-ink">{h.artifact}</span>
          <span className="truncate text-xs text-ink-2">{item.title}</span>
        </div>
      </div>
    </li>
  );
}

/** A finished message longer than this is folded, so one answer can't push the handoffs out. */
const FOLD = 220;
/** While a bot writes, the feed follows its newest words. */
const TAIL = 320;

interface Live {
  role: Role;
  text: string;
  streaming: boolean;
  /** What the bot is doing ("editing server.js"), or its status. */
  label: string;
}

/**
 * What a bot is writing right now, or the last thing it said. Streams as it is written; with
 * Reduce Motion it shows the message only once it is complete.
 */
function LiveItem({ role, text, streaming, label }: Live) {
  const [open, setOpen] = useState(false);
  const long = !streaming && text.length > FOLD;
  const shown = streaming && text.length > TAIL ? `…${text.slice(-TAIL)}` : text;
  return (
    <li data-testid={`live-${role}`} className="flex gap-[9px] border-b border-line px-4 py-2.5">
      <Avatar role={role} status={streaming ? "thinking" : undefined} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-ink">{ROLES[role].name}</span>
          <span className={`min-w-0 flex-1 truncate text-right text-2xs ${streaming ? "text-busy" : "text-ink-3"}`}>{streaming ? label : t("said")}</span>
        </div>
        <div className={`relative rounded-lg border border-line bg-surface px-2.5 py-2 ${long && !open ? "max-h-[92px] overflow-hidden" : ""}`}>
          <BotText text={shown} className={`text-ink-2 ${streaming ? "caret" : ""}`} />
          {long && !open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 rounded-b-[9px] bg-gradient-to-t from-surface to-transparent" />}
        </div>
        {long && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="self-start text-2xs font-medium text-ink-2 hover:text-ink">
            {open ? t("Show less") : t("Show more")}
          </button>
        )}
      </div>
    </li>
  );
}

function liveItems(bots: Bots, reduced: boolean): Live[] {
  return (Object.entries(bots) as [Role, NonNullable<Bots[Role]>][])
    .map(([role, b]) => {
      const label = statusLabel(b);
      return b.streaming && !reduced ? { role, text: b.streaming, streaming: true, label } : { role, text: b.lastText ?? "", streaming: false, label };
    })
    .filter((i) => i.text)
    .sort((a, b) => Number(b.streaming) - Number(a.streaming));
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
    <div className="shrink-0 border-t border-line px-4 py-3">
      {error && <p role="alert" className="pb-1.5 text-2xs text-bad">{error}</p>}
      <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-subtle px-2.5 text-sm text-ink-3 focus-within:border-primary">
        <input
          id="composer"
          aria-label={t("Message to the PM bot")}
          disabled={!onSend}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
          placeholder={t("Tell the team what to do next…")}
        />
        <CornerDownLeft size={13} />
      </label>
    </div>
  );
}

/** How many handoffs the feed shows before "Show earlier events". */
const RECENT = 8;

type FeedProps = { activity: Activity[]; now: number; bots?: Bots; onSend?: (text: string) => Promise<void>; conversation?: HistoryEntry[] };

export function ActivityFeed({ activity, now, bots = {}, onSend, conversation }: FeedProps) {
  const reduced = useReducedMotion();
  const live = liveItems(bots, reduced);
  const [all, setAll] = useState(false);
  const shown = all ? activity : activity.slice(0, RECENT);
  const working = Object.values(bots).filter((b) => b && (b.status === "thinking" || b.status === "working")).length;
  const panel = usePanel("activity", 292, 240, 560);
  if (conversation) {
    const messages = conversation.flatMap((entry) => {
      const text = entry.asked?.text ?? (entry.event?.type === "text" ? entry.event.text : null);
      if (!text) return [];
      return [{ role: entry.asked ? "po" as const : entry.bot, at: entry.at_ms, text }];
    }).slice(-3).reverse();
    return (
      <section className="graphite-board-panel graphite-conversation" aria-label={t("Bot conversations")}>
        <h2 className="graphite-panel-heading">{t("Bot conversations")}</h2>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {live.length > 0 ? (
            <ul>{live.map((item) => <LiveItem key={item.role} {...item} />)}</ul>
          ) : messages.length > 0 ? (
            <ul>{messages.map(({ role, at, text }, index) => (
              <li key={`${role}:${at}:${index}`} className="border-b border-line px-4 py-2">
                <div className="flex items-center gap-2 text-xs text-ink-2">
                  <Avatar role={role} size={20} /> {ROLES[role].name}
                  <span className="ml-auto font-mono text-2xs">{ago(at, now)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs">{text}</p>
              </li>
            ))}</ul>
          ) : (
            <p className="px-4 py-3 text-xs text-ink-2">{t("Send a message to start a conversation.")}</p>
          )}
        </div>
        <Composer onSend={onSend} />
      </section>
    );
  }
  if (panel.collapsed) {
    return (
      <Rail panel={panel} side="right" label={t("Show activity")}>
        <PanelRight size={15} />
      </Rail>
    );
  }
  return (
    <aside data-tour="activity" aria-label={t("Activity")} style={{ width: panel.width }} className="relative flex shrink-0 flex-col border-l border-line">
      <Resizer panel={panel} edge="left" label={t("Resize activity")} />
      <header className="flex h-11 shrink-0 items-center gap-2 px-4">
        <h2 className="flex-1 text-sm font-semibold">{t("Activity")}</h2>
        <span className={`h-[7px] w-[7px] rounded-full ${working ? "busy-dot bg-busy" : "bg-ok"}`} />
        <span className="text-2xs text-ink-2">{working ? t("{0} working", working) : t("Live")}</span>
        <HidePanel onClick={panel.toggle} label={t("Hide activity")} />
      </header>
      {/* One scroll area for everything, so the composer below always stays on screen. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {live.length > 0 && (
          <>
            <h3 className="px-4 pt-1 pb-1.5 text-2xs font-semibold text-ink-3">{t("From the bots")}</h3>
            <ul aria-label={t("Live")}>
              {live.map((i) => (
                <LiveItem key={i.role} {...i} />
              ))}
            </ul>
            <h3 className="px-4 pt-3 pb-1.5 text-2xs font-semibold text-ink-3">{t("Handoffs")}</h3>
          </>
        )}
        {activity.length === 0 ? (
          <p className="px-4 py-6 text-xs text-ink-3">{t("No handoffs yet. They show up here as the team works.")}</p>
        ) : (
          <ul>
            {shown.map((a) => (
              <FeedItem key={`${a.handoff.artifact}-${a.handoff.at_ms}`} item={a} now={now} />
            ))}
          </ul>
        )}
        {shown.length < activity.length && (
          <button onClick={() => setAll(true)} className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-ink-2 hover:text-ink">
            <ChevronDown size={12} />{" "}{plural(activity.length - shown.length, "Show {0} earlier event", "Show {0} earlier events")}
          </button>
        )}
      </div>
      <Composer onSend={onSend} />
    </aside>
  );
}
