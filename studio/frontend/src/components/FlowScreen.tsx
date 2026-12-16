import type { PermissionRequest } from "../lib/permissions";
// Handoff flow, live: the map of the team, the interaction timeline and the live feed. The
// layout follows the room it gets ("Handoff Flow · Live" frames of conclave-studio.pen): a wide
// window gives the feed more room, a narrow one shows one view at a time in tabs and announces
// new handoffs between bots with a toast.
import type { HistoryEntry } from "../lib/history";
import { Pause } from "lucide-react";
import { useState } from "react";
import type { Bots } from "../lib/bots";
import { isBetweenBots } from "../lib/flow";
import { ROLES } from "../lib/format";
import { useFlash } from "../lib/motion";
import { useWidth } from "../lib/resize";
import type { Activity } from "../lib/types";
import type { NextStep } from "../lib/nextSteps";
import { NextStepsStrip } from "./NextStep";
import { Feed } from "./flow/Feed";
import { Graph } from "./flow/Graph";
import { type TimeRange, Timeline, firstRange } from "./flow/Timeline";
import { Toolbar } from "./Toolbar";
import { Pill } from "./shared";
import { t } from "../lib/i18n";
import { Button } from "@/components/ui/button";

export { EDGES } from "./flow/Graph";

/** Below this width of the screen's area the views go into tabs. */
const COMPACT = 900;
/** From this width on the feed gets more room. */
const WIDE = 1360;
const TOAST_MS = 6000;

type Tab = "map" | "interaction" | "feed";

export interface FlowScreenProps {
  activity: Activity[];
  /** The bots' kept conversations, for the live feed. */
  history?: HistoryEntry[];
  bots: Bots;
  now: number;
  repo: string;
  /** Decisions waiting in the inbox, shown on the PO's card. */
  pending?: number;
  onOpen?: (id: string) => void;
  onInbox?: () => void;
  onPermission?: (request: PermissionRequest) => void;
  onPauseAll?: (paused: boolean) => void;
  /** What the PO can do next, shown above the map. */
  steps?: NextStep[];
  onStep?: (step: NextStep) => void;
  onDismissStep?: (step: NextStep) => void;
}

/** In a narrow window: the newest handoff between bots, for a few seconds. */
function Toast({ activity, onFeed }: { activity: Activity[]; onFeed: () => void }) {
  const last = activity.find(isBetweenBots);
  const key = last ? `${last.handoff.artifact}@${last.handoff.at_ms}` : null;
  const showing = useFlash(key, TOAST_MS);
  if (!last || !showing) return null;
  const h = last.handoff;
  return (
    <div role="status" data-testid="flow-toast" className="absolute right-5 bottom-5 z-10 flex w-[340px] flex-col gap-1 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 shadow-lg">
      <div className="flex items-center gap-2 text-2xs font-semibold">
        <span className="text-ink">{`${ROLES[h.from].short} → ${ROLES[h.to].short} · ${h.artifact}`}</span>
        <span className="flex-1" />
        <button onClick={onFeed} className="text-primary-text">{t("Open feed")}</button>
      </div>
      <p className="line-clamp-2 text-xs text-ink-2">{h.note ?? last.title}</p>
    </div>
  );
}

export function FlowScreen({ activity, history = [], bots, now, repo, pending = 0, onOpen, onInbox, onPermission, onPauseAll, steps = [], onStep = () => {}, onDismissStep = () => {} }: FlowScreenProps) {
  const [range, setRange] = useState<TimeRange>(() => firstRange(activity, now));
  const [tab, setTab] = useState<Tab>("map");
  const [area, width] = useWidth<HTMLDivElement>(1272);
  const compact = width < COMPACT;
  const working = Object.values(bots).filter((b) => b && (b.status === "thinking" || b.status === "working")).length;
  const running = Object.values(bots).some((b) => b && ["thinking", "working", "waiting_for_po"].includes(b.status));
  const graph = <Graph activity={activity} bots={bots} pending={pending} next={steps[0]?.title} className="h-full w-full" />;
  const strip = <NextStepsStrip steps={steps} onDo={onStep} onDismiss={onDismissStep} />;
  const timeline = <Timeline activity={activity} bots={bots} now={now} range={range} onRange={setRange} onOpen={onOpen} />;
  const feed = (className: string) => <Feed activity={activity} history={history} bots={bots} now={now} onOpen={onOpen} onInbox={onInbox} onPermission={onPermission} className={className} />;
  const tabs: [Tab, string][] = [["map", t("Map")], ["interaction", t("Interaction")], ["feed", t("Live feed")]];
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Handoff flow")} description={t("See how work moves between agents and when it returns to you.")} breadcrumb={repo}>
        <Pill tone={working ? "ok" : "idle"}>{working ? t("Live · {0} working", working) : t("Live · idle")}</Pill>
        {onPauseAll && (
          <Button variant="outline" size="sm" disabled={!running} onClick={() => onPauseAll(true)}>
            <Pause size={13} className="text-ink-2" />{" "}{t("Pause bots")}
          </Button>
        )}
      </Toolbar>
      <div ref={area} className="studio-flow-layout relative flex min-h-0 flex-1" data-layout={compact ? "compact" : width >= WIDE ? "wide" : "standard"}>
        {compact ? (
          <div className="flex min-w-0 flex-1 flex-col">
            <div role="tablist" aria-label={t("Flow views")} className="flex gap-4 border-b border-line px-6 pt-2.5">
              {tabs.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`-mb-px border-b-2 pb-2 text-sm ${tab === id ? "border-primary font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}>
                  {label}
                </button>
              ))}
            </div>
            {tab === "map" && strip}
            {tab === "map" && <div data-tour="flow-map" className="min-h-0 flex-1 bg-subtle p-3">{graph}</div>}
            {tab === "interaction" && <div className="min-h-0 flex-1 overflow-y-auto">{timeline}</div>}
            {tab === "feed" && feed("min-h-0 flex-1")}
            {tab !== "feed" && <Toast activity={activity} onFeed={() => setTab("feed")} />}
          </div>
        ) : (
          <>
            <div className="studio-flow-map flex min-w-0 flex-1 flex-col bg-subtle">
              {strip}
              <div data-tour="flow-map" className="min-h-[280px] flex-1 bg-subtle px-4 py-3">{graph}</div>
              <div className="shrink-0 overflow-y-auto">{timeline}</div>
            </div>
            {feed(`studio-flow-feed shrink-0 border-l border-line ${width >= WIDE ? "w-[360px]" : "w-[320px]"}`)}
          </>
        )}
      </div>
    </main>
  );
}
