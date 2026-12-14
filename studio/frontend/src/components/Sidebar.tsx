import { Rail, Resizer, usePanel, useWindowWidth } from "../lib/resize";
import { Activity, ChevronDown, ChevronRight, ChevronsUpDown, FileText, FolderGit2, GitBranch, Inbox, Kanban, Moon, PanelLeft, Pause, Play, Plus, Route, Settings2, ShieldCheck, Sun, Timer, Users, Workflow, Wrench, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { ROLES, TEAM } from "../lib/format";
import { type Bots, type ContextUse, type Plan, fullness, statusLabel } from "../lib/bots";
import { useTheme } from "../lib/theme";
import type { BotStatus, Project, Role, Runtime, RuntimeCheck } from "../lib/types";
import { Avatar } from "./Avatar";
import { ContextMeter, PlanMeter } from "./shared";
import { t } from "../lib/i18n";
import { inDesktop } from "../lib/desktop";
import { LangToggle } from "./LangToggle";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { graphiteEnabled } from "./graphite/TitleBar";
import { HelpMenu } from "./tour/HelpMenu";

export type Screen = "board" | "inbox" | "flow" | "documents" | "roadmap" | "sprints" | "team" | "models" | "requirements" | "guide" | "slop" | "security";

function NavItem({ icon, label, active, badge, onClick }: { icon: ReactNode; label: string; active?: boolean; badge?: number; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      aria-current={active ? "page" : undefined}
      title={onClick ? undefined : t("Coming in a later version")}
      className={`studio-sidebar-nav-item flex h-7 items-center gap-[7px] rounded-lg pr-2 pl-[25px] text-left text-sm text-ink disabled:opacity-60 ${active ? "bg-primary-soft font-semibold" : "hover:bg-hover"}`}
    >
      <span className={active ? "text-primary" : "text-ink-2"}>{icon}</span>
      <span className="flex-1">{label}</span>
      {badge ? <span className="rounded-lg bg-needs-po-soft px-1.5 py-px font-mono text-2xs font-semibold text-needs-po">{badge}</span> : null}
    </button>
  );
}

function statusColor(status: BotStatus): string {
  if (status === "blocked") return "text-bad";
  if (status === "thinking" || status === "working") return "text-busy";
  if (status === "waiting_for_po") return "text-needs-po";
  return "text-ink-3";
}

/** Switches between light and dark. The icon shows the theme you would switch to. */
function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const label = theme === "dark" ? t("Switch to light theme") : t("Switch to dark theme");
  return (
    <button onClick={toggle} aria-label={label} title={label} className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink">
      {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
    </button>
  );
}

const RUNTIME_NAMES: [Runtime, string][] = [["claude", t("Claude Code")], ["codex", t("Codex")]];

/** One gauge per installed runtime: the fullest context window among the bots that run on it. */
/** What a gauge says before any bot ran on the runtime: the meter fills from bot runs, not from the account. */
function beforeFirstRun(check: RuntimeCheck | undefined): string {
  if (!check) return t("No run yet");
  if (!check.installed) return t("Not installed");
  return check.logged_in ? t("Signed in · no run yet") : t("Not signed in");
}

/** Shown first, in this order; other windows follow by name. */
const WINDOW_ORDER = ["five_hour", "seven_day"];

function RuntimeMeters({ runtimes, bots, accounts, now }: { runtimes: Partial<Record<Role, Runtime>>; bots: Bots; accounts: RuntimeCheck[]; now: number }) {
  const on = (runtime: Runtime) => (Object.keys(runtimes) as Role[]).filter((r) => runtimes[r] === runtime).map((r) => bots[r]);
  const fullest = (runtime: Runtime): ContextUse | undefined =>
    on(runtime)
      .map((b) => b?.context)
      .filter((c): c is ContextUse => c !== undefined)
      .sort((a, b) => (fullness(b) ?? -1) - (fullness(a) ?? -1))[0];
  // Every bot on a runtime uses the same account, so their reports describe the same limits.
  const plan = (runtime: Runtime): Plan => Object.assign({}, ...on(runtime).map((b) => b?.plan ?? {}));
  const rank = (w: string) => (WINDOW_ORDER.includes(w) ? WINDOW_ORDER.indexOf(w) : WINDOW_ORDER.length);
  return (
    <section aria-label={t("Usage")} className="flex flex-col gap-3 border-t border-line px-4 py-3">
      {RUNTIME_NAMES.map(([runtime, name]) => {
        const limits = plan(runtime);
        const windows = Object.keys(limits).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
        return (
          <div key={runtime} data-testid={`usage-${runtime}`} className="flex flex-col gap-1.5">
            <ContextMeter label={name} context={fullest(runtime)} empty={beforeFirstRun(accounts.find((a) => a.runtime === runtime))} />
            {windows.map((w) => (
              <PlanMeter key={w} window={w} limit={limits[w]} now={now} />
            ))}
          </div>
        );
      })}
    </section>
  );
}

type ProjectActions = Pick<SidebarProps, "onSwitch" | "onAdd" | "onForget">;

/** The other repositories, collapsed, and the way to add one. Studio shows one repo at a time. */
function OtherProjects({ projects, onSwitch, onAdd, onForget }: { projects: Project[] } & ProjectActions) {
  return (
    <ul className="flex flex-col gap-px px-2 pt-px" aria-label={t("Other repositories")}>
      {projects.map((p) => (
        <li key={p.path} className="group flex h-7 items-center rounded-lg hover:bg-hover">
          <button
            onClick={() => onSwitch?.(p.path)}
            disabled={!p.exists}
            title={p.exists ? p.path : t("{0} (folder not found)", p.path)}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left disabled:opacity-50"
          >
            <ChevronRight size={11} className="shrink-0 text-ink-3" />
            <FolderGit2 size={14} className="shrink-0 text-ink-3" />
            <span className="truncate font-mono text-xs text-ink-2">{p.name}</span>
          </button>
          {onForget && (
            <button onClick={() => onForget(p.path)} aria-label={t("Remove {0} from the list", p.name)} title={t("Remove from the list")} className="mr-1 rounded p-0.5 text-ink-3 opacity-0 hover:text-ink focus:opacity-100 group-hover:opacity-100">
              <X size={11} />
            </button>
          )}
        </li>
      ))}
      {onAdd && (
        <li>
          <button onClick={onAdd} className="flex h-7 w-full items-center gap-1.5 rounded-lg px-2 text-left text-xs text-ink-2 hover:bg-hover hover:text-ink">
            <Plus size={11} className="text-ink-3" />
            {t("Add repository…")}
          </button>
        </li>
      )}
    </ul>
  );
}

function ProjectMenu({ repo, path, projects, onSwitch, onAdd, onForget, onClose, onHide }: {
  repo: string;
  path: string;
  projects: Project[];
  onClose?: () => void;
  onHide: () => void;
} & ProjectActions) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger className="studio-sidebar-project" aria-label={t("Switch repository")} title={path}>
      <FolderGit2 size={17} className="studio-sidebar-project-icon" />
      <span><strong>{repo}</strong><small>{t("Local repository")}</small></span>
      <ChevronsUpDown size={13} aria-hidden />
    </PopoverTrigger>
    <PopoverContent align="start" aria-label={t("Repositories")} className="w-64 gap-1 border border-line p-2">
      <OtherProjects projects={projects} onForget={onForget}
        onSwitch={onSwitch && ((next) => { setOpen(false); onSwitch(next); })}
        onAdd={onAdd && (() => { setOpen(false); onAdd(); })} />
      <div className="border-t border-line pt-1">
        {onClose && <button type="button" className="studio-sidebar-menu-action" onClick={() => { setOpen(false); onClose(); }}>
          <X size={14} />{t("Close project")}
        </button>}
        <button type="button" className="studio-sidebar-menu-action" onClick={() => { setOpen(false); onHide(); }}>
          <PanelLeft size={14} />{t("Hide sidebar")}
        </button>
      </div>
    </PopoverContent>
  </Popover>;
}

function SidebarSettings({ children, onSetup }: { children?: ReactNode; onSetup?: () => void }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger aria-label={t("Sidebar settings")} title={t("Sidebar settings")} className="studio-sidebar-settings">
      <Settings2 size={14} />
    </PopoverTrigger>
    <PopoverContent side="top" align="end" aria-label={t("Sidebar settings")} className="w-60 gap-1 border border-line p-2">
      <div className="studio-sidebar-menu-action"><span className="flex-1">{t("Language")}</span><LangToggle /></div>
      {onSetup && <button type="button" className="studio-sidebar-menu-action" onClick={() => { setOpen(false); onSetup(); }}>
        <Settings2 size={14} />{t("Runtimes and sign-in")}
      </button>}
      {children}
    </PopoverContent>
  </Popover>;
}

interface SidebarProps {
  repo: string;
  path: string;
  /** Repositories opened before. The open one is left out of the list below it. */
  projects?: Project[];
  onSwitch?: (path: string) => void;
  /** Opens the folder picker to add a repository. */
  onAdd?: () => void;
  onForget?: (path: string) => void;
  /** Closes the open repository and goes back to the picker. */
  onClose?: () => void;
  inbox: number;
  bots: Bots;
  screen: Screen | null;
  onNavigate: (s: Screen) => void;
  /** The bot whose detail is open. */
  bot?: Role | null;
  onOpenBot?: (role: Role) => void;
  /** Pause or resume every running bot. */
  onPauseAll?: (paused: boolean) => void;
  /** Which runtime each bot runs on, for the context meters. */
  runtimes?: Partial<Record<Role, Runtime>>;
  /** Whether each CLI is installed and signed in, shown until a bot has run on it. */
  accounts?: RuntimeCheck[];
  /** The current time, to say when a plan limit resets. */
  now?: number;
  /** Opens the runtimes screen (sign in to claude and codex). */
  onSetup?: () => void;
  /** How many requirements need the PO, shown next to the Requirements entry. */
  attention?: number;
  /** Shows Studio's log file. */
  onLogs?: () => void;
}

/** Below this window width the sidebar folds to a rail by itself. */
const NARROW_WINDOW = 1100;

export function Sidebar({ repo, path, projects = [], onSwitch, onAdd, onForget, onClose, inbox, bots, screen, onNavigate, bot = null, onOpenBot, onPauseAll, onSetup, runtimes, accounts = [], now = Date.now(), attention = 0, onLogs }: SidebarProps) {
  const graphite = graphiteEnabled();
  const live = Object.values(bots);
  const active = live.filter((b) => b && ["thinking", "working", "waiting_for_po"].includes(b.status)).length;
  const paused = live.filter((b) => b?.status === "paused").length;
  const saved = usePanel("sidebar", graphite ? 214 : 240, 200, 420);
  // In a narrow window the sidebar folds on its own; opening it there lasts until it is hidden again.
  const [peek, setPeek] = useState(false);
  const narrow = useWindowWidth() < NARROW_WINDOW;
  const panel = narrow ? { ...saved, collapsed: !peek, toggle: () => setPeek(!peek) } : saved;
  if (panel.collapsed) {
    return (
      <Rail panel={panel} side="left" label={t("Show sidebar")}>
        <PanelLeft size={15} />
      </Rail>
    );
  }
  const otherProjects = projects.filter((project) => project.path !== path);
  const usage = runtimes && <RuntimeMeters runtimes={runtimes} bots={bots} accounts={accounts} now={now} />;
  return (
    <aside style={{ width: panel.width }} data-graphite-menu={graphite || undefined} className="studio-sidebar relative flex shrink-0 flex-col border-r border-line bg-sidebar" data-tauri-drag-region>
      <Resizer panel={panel} edge="right" label={t("Resize sidebar")} />
      {graphite ? <ProjectMenu repo={repo} path={path} projects={otherProjects}
        onSwitch={onSwitch} onAdd={onAdd} onForget={onForget} onClose={onClose} onHide={panel.toggle} /> : <>
        <div className="flex h-[52px] items-center justify-end px-[18px] text-ink-3" data-tauri-drag-region data-window-titlebar>
          <button onClick={panel.toggle} aria-label={t("Hide sidebar")} title={t("Hide sidebar")} className="rounded-md p-1 hover:bg-hover hover:text-ink">
            <PanelLeft size={15} />
          </button>
        </div>
        <div className="px-4 pt-3.5 pb-1.5 text-2xs font-semibold text-ink-3">{t("Projects")}</div>
      </>}
      <div className="studio-sidebar-scroll">
        {graphite && <p className="studio-sidebar-section-label">{t("Workspace")}</p>}
        <nav data-tour="nav" className="flex flex-col gap-px px-2">
          {!graphite && <div className="flex h-7 items-center gap-1.5 px-2">
            <ChevronDown size={11} className="text-ink-3" />
            <FolderGit2 size={14} className="text-ink-2" />
            <span className="min-w-0 flex-1 truncate font-mono text-xs font-semibold">{repo}</span>
            {onClose && (
              <button onClick={onClose} aria-label={t("Close {0}", repo)} title={t("Close project")} className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink">
                <X size={12} />
              </button>
            )}
          </div>}
          <NavItem icon={<Kanban size={14} />} label={t("Team board")} active={screen === "board"} onClick={() => onNavigate("board")} />
          <NavItem icon={<Inbox size={14} />} label={t("Decision inbox")} badge={inbox} active={screen === "inbox"} onClick={() => onNavigate("inbox")} />
          <NavItem icon={<Workflow size={14} />} label={t("Handoff flow")} active={screen === "flow"} onClick={() => onNavigate("flow")} />
          <NavItem icon={<FileText size={14} />} label={t("Documents")} active={screen === "documents"} onClick={() => onNavigate("documents")} />
          <NavItem icon={<Route size={14} />} label={t("Roadmap")} active={screen === "roadmap"} onClick={() => onNavigate("roadmap")} />
          <NavItem icon={<Timer size={14} />} label={t("Sprints")} active={screen === "sprints"} onClick={() => onNavigate("sprints")} />
          <NavItem icon={<Users size={14} />} label={t("Team settings")} active={screen === "team" || screen === "models"} onClick={() => onNavigate("team")} />
          <NavItem icon={<Wrench size={14} />} label={t("Requirements")} badge={attention} active={screen === "requirements"} onClick={() => onNavigate("requirements")} />
          {inDesktop() && <NavItem icon={<Activity size={14} />} label={t("AI Slop")} active={screen === "slop"} onClick={() => onNavigate("slop")} />}
          {inDesktop() && <NavItem icon={<ShieldCheck size={14} />} label={t("AI Security")} active={screen === "security"} onClick={() => onNavigate("security")} />}
        </nav>
        {!graphite && <OtherProjects projects={otherProjects} onSwitch={onSwitch} onAdd={onAdd} onForget={onForget} />}
        <div className="studio-sidebar-team-heading flex items-center px-4 pt-[22px] pb-1.5 text-2xs font-semibold text-ink-3">
          <span className="flex-1">{t("Team")}</span>
          {onPauseAll && active + paused > 0 && (
            <button onClick={() => onPauseAll(active > 0)} className="flex items-center gap-1 rounded px-1 font-medium text-ink-2 hover:bg-hover hover:text-ink">
              {active > 0 ? <Pause size={10} /> : <Play size={10} />} {active > 0 ? t("Pause all") : t("Resume all")}
            </button>
          )}
        </div>
        <ul className="studio-sidebar-team flex flex-col gap-px px-2" aria-label={t("Team")}>
          {TEAM.map((role) => {
            const live = bots[role];
            const status = live?.status ?? "idle";
            const label = role === "po" ? graphite ? t("You") : t("Human") : statusLabel(live);
            const name = graphite ? role === "po" ? t("Product Owner") : ROLES[role].short : ROLES[role].name;
            return (
              <li key={role}>
                <button
                  data-status={status}
                  onClick={role === "po" || !onOpenBot ? undefined : () => onOpenBot(role)}
                  aria-current={bot === role ? "page" : undefined}
                  className={`flex h-8 w-full items-center gap-[9px] rounded-lg px-2 text-left ${bot === role ? "bg-primary-soft" : role === "po" ? "cursor-default" : "hover:bg-hover"}`}
                >
                  {graphite
                    ? <span className="studio-sidebar-avatar" style={{ "--sidebar-role": ROLES[role].color } as CSSProperties} aria-hidden>{ROLES[role].initials}</span>
                    : <Avatar role={role} status={role === "po" ? undefined : status} />}
                  <span className={`min-w-0 flex-1 truncate text-sm ${bot === role ? "font-semibold" : ""}`}>{name}</span>
                  <span data-testid={`status-${role}`} className={`max-w-[110px] truncate text-2xs ${role === "po" ? "text-ink-3" : statusColor(status)}`} title={label}>
                    {label}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {!graphite && usage}
      {graphite ? <div data-tour="sidebar-footer" className="studio-sidebar-footer">
        <div className="min-w-0 flex-1">{onLogs && <HelpMenu onLogs={onLogs} />}</div>
        <ThemeToggle />
        <SidebarSettings onSetup={onSetup}>{usage}</SidebarSettings>
      </div> : <div data-tour="sidebar-footer" className="border-t border-line">
        {onLogs && (
          <div className="px-2 pt-2">
            <HelpMenu onLogs={onLogs} />
          </div>
        )}
        <div className="flex items-center gap-1.5 px-4 py-2.5 text-2xs">
          <GitBranch size={12} className="text-ink-3" />
          <span className="min-w-0 flex-1 truncate font-mono text-ink-2" title={path}>{path}</span>
          <LangToggle />
          <ThemeToggle />
          {onSetup && (
            <button onClick={onSetup} aria-label={t("Runtimes and sign-in")} title={t("Runtimes and sign-in")} className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink">
              <Settings2 size={13} />
            </button>
          )}
        </div>
      </div>}
    </aside>
  );
}
