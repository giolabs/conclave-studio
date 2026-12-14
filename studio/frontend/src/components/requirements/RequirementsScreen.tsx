import { CircleAlert, FileCog, GitBranch, type LucideIcon, Puzzle, RefreshCw, ScrollText, SquareTerminal, TerminalSquare, TriangleAlert, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type RequirementsApi, needsAttention } from "../../lib/requirements";
import type { Requirement, RequirementAction, RequirementStatus } from "../../lib/types";
import { Button } from "@/components/ui/button";

import { InstallFlow } from "./InstallFlow";
import { RepairSheet } from "./RepairSheet";
import { plural, t } from "../../lib/i18n";

const ICONS: Record<string, LucideIcon> = { claude: TerminalSquare, codex: TerminalSquare, git: GitBranch, gh: GitBranch, conclave: SquareTerminal, config: FileCog, team: Users, plugin: Puzzle, gitignore: FileCog };
const PILL: Record<RequirementStatus, string> = { ready: "bg-ok-soft text-ok", outdated: "bg-needs-po-soft text-needs-po", incomplete: "bg-needs-po-soft text-needs-po", missing: "bg-bad-soft text-bad", optional: "bg-idle-soft text-ink-2" };
const LABELS: Record<RequirementAction, string> = { install: t("Install…"), update: t("Update"), sign_in: t("Sign in…"), review: t("Review…"), setup: t("Set up…"), add_to_path: t("Add to PATH") };

function Row({ row, onAct }: { row: Requirement; onAct: (row: Requirement) => void }) {
  const Icon = ICONS[row.id] ?? CircleAlert;
  return (
    <li data-testid={`req-${row.id}`} data-status={row.status} className="flex min-h-[54px] items-center gap-3 border-t border-line px-4 py-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-2">
        <Icon size={16} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="text-base font-medium text-ink">{row.name}</span>
        <span className="truncate text-xs text-ink-2" title={row.detail}>{row.detail}</span>
      </div>
      <span className={`flex h-[21px] shrink-0 items-center rounded-full px-2 text-xs font-medium ${PILL[row.status]}`}>{row.pill}</span>
      <span className="flex w-[104px] shrink-0 justify-end">
        {row.action && (
          <Button size="sm" variant={needsAttention(row) ? "default" : "outline"} onClick={() => onAct(row)}>
            {LABELS[row.action]}
          </Button>
        )}
      </span>
    </li>
  );
}

function Section({ title, note, rows, onAct }: { title: string; note: string; rows: Requirement[]; onAct: (row: Requirement) => void }) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex h-10 items-center gap-2 bg-subtle px-4">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <span className="font-mono text-xs text-ink-3">{note}</span>
      </header>
      <ul>{rows.map((row) => <Row key={row.id} row={row} onAct={onAct} />)}</ul>
    </section>
  );
}

function Banner({ count, onFixAll }: { count: number; onFixAll: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-needs-po-soft px-4 py-3">
      <TriangleAlert size={18} className="shrink-0 text-needs-po" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold text-ink">{plural(count, "{0} item needs attention. Bots that depend on it stay paused.", "{0} items need attention. Bots that depend on them stay paused.")}</span>
        <span className="text-xs leading-[17px] text-ink-2">{t("Studio shows the exact command before running anything. Nothing installs, updates or writes to your repo without your click.")}</span>
      </div>
      <Button size="sm" onClick={onFixAll}>
        {t("Fix all…")}
      </Button>
    </div>
  );
}

/** What a row's button opens. Signing in happens in Terminal, so it is not a sheet. */
type Open = { sheet: "install"; tool: string } | { sheet: "repair" };

function sheetFor(row: Requirement): Open | null {
  if (row.action === "install" || row.action === "update" || row.action === "add_to_path") return { sheet: "install", tool: row.id };
  return row.action === "review" ? { sheet: "repair" } : null;
}

/** The sheets "Fix all…" walks through, one at a time: each tool, then the repository's files once. */
export function fixAllQueue(rows: Requirement[]): Open[] {
  const queue: Open[] = [];
  for (const open of rows.filter(needsAttention).map(sheetFor)) {
    if (open && !(open.sheet === "repair" && queue.some((q) => q.sheet === "repair"))) queue.push(open);
  }
  return queue;
}

interface RequirementsScreenProps {
  api: RequirementsApi;
  /** The open repository's name, or null when none is open. */
  repo: string | null;
  /** Go to the repository setup (`conclave init`). */
  onSetup: () => void;
}

/** What Studio needs to run, on this Mac and in the open repository, with one action per row. */
export function RequirementsScreen({ api, repo, onSetup }: RequirementsScreenProps) {
  const [rows, setRows] = useState<Requirement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<Open[]>([]);
  const fail = (e: unknown) => setError(String(e));
  const reload = useCallback(async () => {
    const found = await api.check();
    setRows(found);
    return found;
  }, [api]);
  useEffect(() => {
    reload().catch(fail);
  }, [reload]);
  const act = (row: Requirement) => {
    setError(null);
    const open = sheetFor(row);
    if (open) return setQueue([open]);
    if (row.action === "setup") return onSetup();
    if (row.action === "sign_in") api.terminal(row.id, null).catch(fail);
  };
  const next = () => {
    setQueue((q) => q.slice(1));
    reload().catch(fail);
  };
  const attention = rows?.filter(needsAttention).length ?? 0;
  const open = queue[0];
  return (
    <main data-tour="requirements" className="flex min-w-0 flex-1 flex-col overflow-y-auto" data-tauri-drag-region>
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-[52px] pb-8">
        <header className="flex items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs text-ink-3">{t("Settings › Requirements")}</span>
            <h1 className="text-2xl font-semibold text-ink">{t("What Studio needs to run")}</h1>
          </div>
          <Button variant="outline" size="sm" onClick={() => api.openLogs().catch(fail)} title={t("Errors and warnings from Studio and from bot runs")}>
            <ScrollText size={13} />{" "}{t("Open logs")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => reload().catch(fail)}>
            <RefreshCw size={13} />{" "}{t("Check again")}
          </Button>
        </header>
        {error && <p role="alert" className="text-xs text-bad">{error}</p>}
        {!rows && !error && <p className="text-sm text-ink-2">{t("Checking this Mac…")}</p>}
        {attention > 0 && <Banner count={attention} onFixAll={() => setQueue(fixAllQueue(rows ?? []))} />}
        {rows && <Section title={t("This Mac")} note={t("tools every project uses")} rows={rows.filter((r) => r.scope === "mac")} onAct={act} />}
        {rows && repo && <Section title={t("This project")} note={repo} rows={rows.filter((r) => r.scope === "project")} onAct={act} />}
        <p className="text-xs text-ink-3">{t("Nothing installs without your click.")}</p>
      </div>
      {open?.sheet === "install" && <InstallFlow key={open.tool} api={api} tool={open.tool} recheck={reload} onClose={next} />}
      {open?.sheet === "repair" && <RepairSheet api={api} repo={repo ?? t("this repository")} onClose={next} />}
    </main>
  );
}
