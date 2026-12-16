import { Activity, ChevronDown, ChevronRight, FileText, FolderOpen, Inbox, Kanban, Route, ShieldCheck, Terminal, Timer, Users, Workflow, Wrench } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { inDesktop } from "../lib/desktop";
import { t } from "../lib/i18n";
import type { Screen } from "./Sidebar";

type Destination = {
  screen: Screen;
  label: string;
  icon: typeof Kanban;
};

const work = [
  { screen: "board", label: t("Team board"), icon: Kanban },
  { screen: "roadmap", label: t("Roadmap"), icon: Route },
  { screen: "sprints", label: t("Sprints"), icon: Timer },
] satisfies Destination[];

const executions = [
  { screen: "operations", label: t("Operations room"), icon: Terminal },
  { screen: "flow", label: t("Handoff flow"), icon: Workflow },
] satisfies Destination[];

const decisions = [
  { screen: "inbox", label: t("Decision inbox"), icon: Inbox },
] satisfies Destination[];

const project = [
  { screen: "documents", label: t("Documents"), icon: FileText },
  { screen: "requirements", label: t("Requirements"), icon: Wrench },
] satisfies Destination[];

const quality = [
  { screen: "slop", label: t("AI Slop"), icon: Activity },
  { screen: "security", label: t("AI Security"), icon: ShieldCheck },
] satisfies Destination[];

const team: Destination = { screen: "team", label: t("Team settings"), icon: Users };

function Count({ count }: { count: number }) {
  return count > 0 ? <span className="studio-sidebar-count rounded-md bg-needs-po-soft px-1.5 font-mono text-2xs font-semibold text-needs-po">{count}</span> : null;
}

type RouteKey = Screen | "bot" | null;

function Section({ route, name, label, icon: Icon, active, count = 0, children }: {
  route: RouteKey; name: string; label: string; icon: Destination["icon"];
  active: boolean; count?: number; children: ReactNode;
}) {
  const id = useId();
  const [disclosure, setDisclosure] = useState({ route, open: active });
  const open = disclosure.open || (route !== disclosure.route && active);
  // A deep link opens its section. Manual folds stay in place until a different page is visited.
  if (route !== disclosure.route) setDisclosure({ route, open });
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="studio-sidebar-group" data-nav-group={name}>
      <button type="button" className="studio-sidebar-nav-item studio-sidebar-group-trigger" data-active={active || undefined}
        aria-expanded={open} aria-controls={id} onClick={() => setDisclosure({ route, open: !open })}>
        <Icon size={15} aria-hidden />
        <span className="min-w-0 flex-1">{label}</span>
        {!open && <Count count={count} />}
        <Chevron className="studio-sidebar-chevron" size={13} aria-hidden />
      </button>
      <div id={id} className="studio-sidebar-group-items" hidden={!open}>{children}</div>
    </div>
  );
}

export function WorkspaceNavigation({ screen, agentOpen, inbox, attention, activeRuns, onNavigate, children }: {
  screen: Screen | null; agentOpen: boolean; inbox: number; attention: number; activeRuns: number;
  onNavigate: (screen: Screen) => void; children?: ReactNode;
}) {
  const route = agentOpen ? "bot" : screen;
  const desktop = inDesktop();
  const includes = (items: Destination[]) => items.some((item) => item.screen === screen);
  const inQuality = desktop && includes(quality);
  const show = ({ screen: id, label, icon: Icon }: Destination) => {
    const selected = screen === id || (id === "team" && screen === "models");
    return <button key={id} type="button" data-screen={id} aria-current={selected ? "page" : undefined}
      onClick={() => onNavigate(id)} className="studio-sidebar-nav-item studio-sidebar-destination">
      <Icon size={14} aria-hidden />
      <span className="min-w-0 flex-1">{label}</span>
      <Count count={id === "inbox" ? inbox : id === "requirements" ? attention : 0} />
    </button>;
  };
  return (
    <nav data-tour="nav" aria-label={t("Workspace navigation")} className="studio-sidebar-navigation">
      {children}
      <Section route={route} name="work" label={t("Work")} icon={Kanban} active={includes(work)}>
        {work.map(show)}
      </Section>
      <Section route={route} name="executions" label={t("Executions")} icon={Terminal} active={agentOpen || includes(executions)} count={activeRuns}>
        {executions.map(show)}
      </Section>
      <Section route={route} name="decisions" label={t("Decisions")} icon={Inbox} active={includes(decisions)} count={inbox}>
        {decisions.map(show)}
      </Section>
      <Section route={route} name="project" label={t("Project")} icon={FolderOpen} active={includes(project) || inQuality} count={attention}>
        {project.map(show)}
        {desktop && <Section route={route} name="quality" label={t("Quality and security")} icon={ShieldCheck} active={inQuality}>
          {quality.map(show)}
        </Section>}
      </Section>
      <div className="studio-sidebar-team-entry">{show(team)}</div>
    </nav>
  );
}
