import { ArrowLeft, FolderClosed } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover";
import { ExplorerDrawer } from "./components/explorer/ExplorerDrawer";
import { UpdateLayer } from "./components/update/UpdateLayer";
import { useRequiredUpdate, RequiredUpdate } from "./components/update/RequiredUpdate";
import { sampleUpdate } from "./lib/sampleUpdate";
import { desktopUpdate } from "./lib/update";
import { LINKS } from "./lib/version";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityFeed } from "./components/ActivityFeed";
import { BoardView } from "./components/BoardView";
import { BotScreen } from "./components/BotScreen";
import { DocumentScreen } from "./components/DocumentScreen";
import { FlowScreen } from "./components/FlowScreen";
import { InboxScreen } from "./components/InboxScreen";
import { requestKey } from "./components/inbox/InboxQueue";
import { ExecutionRun } from "./components/operations/ExecutionRun";
import { executionFor, permissionMatches, permissionRecord, taskExecution, taskReference, type ExecutionFocus, type PermissionRequest } from "./lib/permissions";
import { Home } from "./components/home/Home";
import { Splash, useSplash } from "./components/home/Splash";
import { LatestHandoffs } from "./components/graphite/LatestHandoffs";
import { graphiteEnabled, GraphiteTitleBar } from "./components/graphite/TitleBar";
import { studioAccount } from "./data/account";
import { Onboarding } from "./components/onboarding/Onboarding";
import { Opening } from "./components/RepoStates";
import { SetupWizard } from "./components/setup/SetupWizard";
import { DocMapScreen } from "./components/discovery/DocMapScreen";
import { Design } from "./components/discovery/Design";
import { Discovery } from "./components/discovery/Discovery";
import { OperationsDocument, OperationsRoom } from "./components/operations/OperationsRoom";
import type { ActivityDocument } from "./components/operations/timeline";
import { StartProject } from "./components/start/StartProject";
import { designMark, sampleDesignApi, desktopDesign } from "./lib/design";
import { discoveryMark, sampleDiscovery, desktopDiscovery } from "./lib/discovery";
import { type SetupApi, sampleSetup, desktopSetup } from "./lib/setup";
import { RequirementsScreen } from "./components/requirements/RequirementsScreen";
import { SetupScreen } from "./components/SetupScreen";
import { type Screen, Sidebar } from "./components/Sidebar";
import { DocumentsScreen } from "./components/DocumentsScreen";
import { OPEN_SEARCH, SearchPalette } from "./components/SearchPalette";
import { SecurityScreen } from "./components/SecurityScreen";
import { SlopScreen } from "./components/SlopScreen";
import { SprintsScreen } from "./components/SprintsScreen";
import { RoadmapScreen } from "./components/RoadmapScreen";
import { desktopRoadmap, sampleRoadmap } from "./data/roadmap";
import { TeamScreen } from "./components/TeamScreen";
import { ModelsScreen } from "./components/models/ModelsScreen";
import { AppearanceScreen } from "./components/AppearanceScreen";
import { ShortcutsScreen } from "./components/ShortcutsScreen";
import { GuideScreen } from "./components/GuideScreen";
import { TourLayer } from "./components/tour/TourLayer";
import { type TourPlace, onOpenGuide, startTour } from "./lib/tour";
import { NewIdea, SearchField, Toolbar } from "./components/Toolbar";
import { ApiContext, desktopApi } from "./lib/api";
import * as backend from "./lib/backend";
import { desktopBoard } from "./data/board";
import { Segmented } from "./components/shared";
import { type BotLive, type Bots, type Envelope, reduce } from "./lib/bots";
import { report } from "./lib/errors";
import { sampleApi } from "./lib/sampleApi";
import { SAMPLE_BOARD, SAMPLE_HISTORY, SAMPLE_NOW } from "./lib/sample";
import { desktopOnboarding } from "./lib/onboarding";
import { localized, needsAttention, sampleRequirements, desktopRequirements } from "./lib/requirements";
import { SAMPLE_ONBOARDING, SAMPLE_REPO, sampleOnboarding } from "./lib/sampleOnboarding";
import type { Activity, Board, BoardCard, BotStatus, DocRow, OnboardingState, Opened, Project, Role, Runtime, RuntimeCheck } from "./lib/types";
import { lang, reloadedForLanguage, t } from "./lib/i18n";
import { type Target, useNextSteps } from "./lib/nextSteps";
import { NoticesContext, useNotices } from "./lib/useNotices";
import { NextStepCard } from "./components/NextStep";
import { NoticeBell, NoticeToasts } from "./components/notify/Notifications";
import type { Notice } from "./lib/notices";
import { ConvertLayer, ConvertScreen } from "./components/convert/Convert";
import { desktopConvert, useConvert } from "./lib/convert";
import { useHistory } from "./lib/history";
import { sampleConvert } from "./lib/sampleConvert";

const SAMPLE_PROJECTS: Project[] = [
  { path: "~/sample/checkout-api", name: "checkout-api", exists: true },
  { path: "~/sample/storefront-web", name: "storefront-web", exists: true },
  { path: "~/sample/billing-jobs", name: "billing-jobs", exists: false },
];

/** The open repo, its board and the repos opened before, or sample data in a plain browser. */
function useRepo() {
  const live = backend.inDesktop();
  // A plain browser shows the setup wizard on sample data with `?setup` in the address.
  const sample = new URLSearchParams(window.location.search).has("setup") ? { ...SAMPLE_BOARD, initialized: false } : SAMPLE_BOARD;
  const [opened, setOpened] = useState<Opened | null | undefined>(live ? undefined : { path: SAMPLE_PROJECTS[0].path, board: sample });
  const [projects, setProjects] = useState<Project[]>(live ? [] : SAMPLE_PROJECTS);
  const [error, setError] = useState<string | null>(null);
  // The repo being read, shown while a large one loads.
  const [opening, setOpening] = useState<string | null>(null);
  const fail = (e: unknown) => setError(String(e));

  useEffect(() => {
    if (!live) return;
    let closed = false;
    let stop: (() => void) | undefined;
    (async () => {
      const unsubscribe = await desktopBoard.subscribe(
        (b) => setOpened((o) => (o ? { ...o, board: b } : o)),
        (message) => setError(message),
      );
      if (closed) return unsubscribe();
      stop = unsubscribe;
      const path = await desktopBoard.openedPath();
      const board = path ? await desktopBoard.snapshot() : null;
      const recent = await backend.repoList();
      if (closed) return;
      setOpened(path && board ? { path, board } : null);
      setProjects(recent);
    })().catch((error: unknown) => {
      if (!closed) {
        fail(error);
        setOpened(null);
      }
    });
    return () => {
      closed = true;
      stop?.();
    };
  }, [live]);

  // Opening a repo also puts it first in the list, so the list is read again.
  const open = async (path: string) => {
    setOpening(path);
    try {
      setOpened(await backend.openRepo(path));
      setProjects(await backend.repoList());
    } finally {
      setOpening(null);
    }
  };
  // A repository added from the picker opens on its document map.
  const pick = (then: (path: string) => void) => {
    setError(null);
    backend.pickFolder().then((path) => (path ? open(path).then(() => then(path)) : undefined)).catch(fail);
  };
  const openNew = (path: string) => (live ? open(path) : Promise.resolve(setOpened({ path, board: { ...SAMPLE_BOARD, initialized: false } })));
  const switchTo = (path: string) => {
    setError(null);
    if (!live) return setOpened({ path, board: SAMPLE_BOARD });
    open(path).catch(fail);
  };
  // The setup wizard wrote the config: show the board it returned.
  const ready = (board: Board) => setOpened((o) => (o ? { ...o, board } : o));
  // Back to the picker, with the other repositories to choose from.
  const close = () => {
    setError(null);
    if (!live) return setOpened(null);
    backend.closeRepo().then((list) => {
      setOpened(null);
      setProjects(list);
    }, fail);
  };
  const forget = (path: string) => {
    if (!live) return setProjects((all) => all.filter((p) => p.path !== path));
    backend.forgetRepo(path).then(setProjects).catch(fail);
  };
  // The first-launch screens open the repo themselves and hand it over with the list to show.
  const adopt = (repo: Opened | null, list: Project[]) => {
    setOpened(repo);
    setProjects(list);
  };
  // After a conversion: the project opens again from its files, like any open.
  const reopen = useCallback((path: string) => (live ? open(path) : Promise.resolve()), [live]);
  return { opened, projects, error, opening, pick, openNew, switchTo, close, forget, ready, adopt, reopen, clearError: () => setError(null) };
}

/** Whether the first-launch screens are still due: undefined while asking, null once they are not. */
function useOnboarding(onError: (e: string) => void): [OnboardingState | null | undefined, () => void] {
  // A plain browser shows them on sample data with `?onboarding` in the address.
  const preview = new URLSearchParams(window.location.search).has("onboarding") ? SAMPLE_ONBOARDING : null;
  const [state, setState] = useState<OnboardingState | null | undefined>(backend.inDesktop() ? undefined : preview);
  useEffect(() => {
    if (!backend.inDesktop()) return;
    // An install that cannot tell still opens: the PO gets the app and the reason, not a blank window.
    backend.onboardingState().then(
      (s) => setState(s.done ? null : s),
      (e: unknown) => {
        setState(null);
        onError(String(e));
      },
    );
  }, [onError]);
  return [state, () => setState(null)];
}

/** Which runtime each bot runs on. Read again on every screen change, since Team settings edits it. */
function useRuntimes(path: string | undefined, view: View): Partial<Record<Role, Runtime>> {
  const [runtimes, setRuntimes] = useState<Partial<Record<Role, Runtime>>>({});
  useEffect(() => {
    if (!path) return;
    // Without the team the meters only lose their grouping, so the board still shows.
    api.team().then((team) => setRuntimes(Object.fromEntries(team.map((d) => [d.role, d.runtime]))), () => setRuntimes({}));
  }, [path, view]);
  return runtimes;
}

/** How many requirements need the PO. Read when a repo opens and when the screen is left. */
function useAttention(path: string | undefined, onScreen: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (onScreen) return;
    // Without the count only the sidebar badge is missing; the screen itself reports the error.
    requirementsApi.check().then((rows) => setCount(rows.filter(needsAttention).length), () => setCount(0));
  }, [path, onScreen]);
  return count;
}

/** Whether the search palette is open: ⌘K or any toolbar's search field opens it. */
function useSearch(): [boolean, (open: boolean) => void] {
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const open = () => setSearching(true);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener(OPEN_SEARCH, open);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_SEARCH, open);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return [searching, setSearching];
}

/** Where the developer guide opens: Help and the tour's last dialog send a section, or none. */
function useGuide(show: () => void): string | undefined {
  const [section, setSection] = useState<string | undefined>();
  useEffect(
    () =>
      onOpenGuide((at) => {
        setSection(at);
        show();
      }),
    [show],
  );
  return section;
}

/** The developer guide, read from Home before any repository is open. */
function HomeGuide({ onBack }: { onBack: () => void }) {
  if (graphiteEnabled()) return <GuideScreen onBack={onBack} />;
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center pl-20" data-tauri-drag-region>
        <button onClick={onBack} className="flex items-center gap-1 rounded-full px-3 py-1 text-sm text-ink-2 hover:bg-hover hover:text-ink">
          <ArrowLeft size={14} />
          {t("Back")}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <GuideScreen />
      </div>
    </div>
  );
}

/** Home › New project: open a repository you have, or create one for an idea. */
function StartPage({ onBack, ...props }: { onBack: () => void } & Omit<Parameters<typeof StartProject>[0], "api" | "title" | "onBack">) {
  if (graphiteEnabled()) {
    return (
      <main className="studio-project-page">
        <GraphiteTitleBar title="Conclave Studio" section={t("New project")} />
        <div className="studio-project-scroll">
          <StartProject api={discoveryApi} title={t("Start a project")} onBack={onBack} {...props} />
        </div>
      </main>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center pl-20" data-tauri-drag-region>
        <button onClick={onBack} className="flex items-center gap-1 rounded-full px-3 py-1 text-sm text-ink-2 hover:bg-hover hover:text-ink">
          <ArrowLeft size={14} />
          {t("Back")}
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-8" data-tauri-drag-region>
        <StartProject api={discoveryApi} title={t("Start a project")} {...props} />
      </div>
    </div>
  );
}

/** Where a repository that was just added goes before the board: its document map, or the discovery. */
type Stage = { path: string; kind: "map" | "discovery" | "design"; inputs: string[] };

/** The stage a browser preview opens on: `?map` or `?discovery` in the address. */
function previewStage(path: string | undefined): Stage | null {
  const q = new URLSearchParams(window.location.search);
  if (backend.inDesktop() || !path) return null;
  if (q.has("map")) return { path, kind: "map", inputs: [] };
  if (q.has("discovery")) return { path, kind: "discovery", inputs: [] };
  if (q.has("design")) return { path, kind: "design", inputs: [] };
  return null;
}

/** Creating a project from an idea: its folder, then the repository opened on the discovery. */
function useCreate(openNew: (path: string) => Promise<unknown>, onCreated: (path: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = (parent: string, name: string, git: boolean) => {
    setBusy(true);
    setError(null);
    discoveryApi
      .createProject(parent, name, git)
      .then(async (path) => {
        await openNew(path);
        onCreated(path);
      })
      .catch((e: unknown) => setError(String(e)))
      .finally(() => setBusy(false));
  };
  return { busy, error, create };
}

/** The map and discovery stages of a repository just added, and the start page that leads to them. */
function useStage(path: string | undefined, pick: (then: (path: string) => void) => void, openNew: (path: string) => Promise<unknown>, setView: (view: View) => void) {
  const [stage, setStage] = useState<Stage | null>(() => previewStage(path));
  const [starting, setStarting] = useState(() => !backend.inDesktop() && new URLSearchParams(window.location.search).has("start"));
  const addRepo = () => pick((added) => setStage({ path: added, kind: "map", inputs: [] }));
  const toDiscovery = (at: string, inputs: string[] = []) => {
    setStage({ path: at, kind: "discovery", inputs });
    setView({ screen: "board" });
  };
  const created = useCreate(openNew, (at) => {
    setStarting(false);
    toDiscovery(at);
  });
  const leaveDiscovery = (at: string, to: View) => {
    discoveryMark.clear(at);
    designMark.clear(at);
    setStage(null);
    setView(to);
  };
  const toDesign = (at: string) => {
    discoveryMark.clear(at);
    setStage({ path: at, kind: "design", inputs: [] });
  };
  return { stage, setStage, starting, setStarting, addRepo, toDiscovery, toDesign, created, leaveDiscovery };
}

/** The sprint the board names in its summary: the active one, if the repo has one. */
function useActiveSprint(path: string | undefined, cards: number): DocRow | undefined {
  const [result, setResult] = useState<{ path: string; sprint?: DocRow }>();
  useEffect(() => {
    if (!path) return;
    let active = true;
    // Opening Home or switching repos should not load or show another repo's sprint.
    const update = (docs: DocRow[]) => {
      if (active) setResult({ path, sprint: docs.find((doc) => doc.kind === "sprint" && doc.status === "active") });
    };
    api.documents().then(update, () => update([]));
    return () => { active = false; };
  }, [path, cards]);
  return result?.path === path ? result?.sprint : undefined;
}

/** The folder name of a repository path. */
function name(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

type ArchitectureRoute = { scenario?: string };
type View =
  | { screen: Screen; decisionId?: string; boardTask?: string; decisionFocusAt?: number; operationsFile?: ActivityDocument; permission?: PermissionRequest; execution?: ExecutionFocus; returnToWizard?: boolean }
  | { document: string; task?: number; architecture?: ArchitectureRoute; architectureReturn?: { spec: string; route: ArchitectureRoute } }
  | { bot: Role };

const VIEW_KEY = "conclave-studio-view";

/** The view this window showed before it loaded again, or the board. */
function storedView(): View {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? "null");
    if (kept && typeof kept === "object" && ("screen" in kept || "document" in kept || "bot" in kept)) return kept as View;
  } catch (e) {
    report(`could not read the last view, showing the board: ${String(e)}`);
  }
  return { screen: "board" };
}

/** Where the PO is. It survives a reload of the window, and goes back to the board in another repo. */
function useView(path: string | undefined): [View, (view: View) => void] {
  const [view, setView] = useState<View>(storedView);
  const shown = useRef(path);
  useEffect(() => {
    if (shown.current !== undefined && path !== shown.current) setView({ screen: "board" });
    shown.current = path;
  }, [path]);
  useEffect(() => sessionStorage.setItem(VIEW_KEY, JSON.stringify(view)), [view]);
  return [view, setView];
}

/**
 * Live bot state for the open repo. The app keeps what each bot's current turn reported, so
 * a window that loads again (a language switch, a reload) still shows a pending approval.
 */
function useBots(path: string | undefined, onLive: { current: ((before: Bots, env: Envelope) => void) | null }): Bots {
  const [bots, setBots] = useState<Bots>({});
  // The state the newest event applies to, for the notification it may make.
  const latest = useRef<Bots>({});
  latest.current = bots;
  useEffect(() => {
    setBots({});
    if (!backend.inDesktop()) return;
    let stop: (() => void) | undefined;
    let closed = false;
    // Events that arrive while the kept ones are read are applied after them.
    let early: Envelope[] | null = [];
    (async () => {
      const listening = await backend.onBotEvent((env) => {
        if (early) return early.push(env);
        onLive.current?.(latest.current, env);
        latest.current = reduce(latest.current, env);
        setBots((b) => reduce(b, env));
      });
      if (closed) return listening();
      stop = listening;
      const kept = await backend.botReplay();
      setBots([...kept, ...(early ?? [])].reduce(reduce, {}));
    })()
      .catch((e: unknown) => report(`could not read the bots' current state: ${String(e)}`))
      .finally(() => (early = null));
    return () => {
      closed = true;
      stop?.();
    };
  }, [path, onLive]);
  return bots;
}

const api = backend.inDesktop() ? desktopApi : sampleApi();
const NO_CARDS: BoardCard[] = [];
const NO_ACTIVITY: Activity[] = [];
const setupApis = new Map<string, SetupApi>();

/** One wizard API per repository, so the wizard keeps its answers while the app re-renders. */
function setupFor(path: string): SetupApi {
  let found = setupApis.get(path);
  if (!found) {
    found = backend.inDesktop() ? desktopSetup(path) : sampleSetup({ ...SAMPLE_REPO, path, name: name(path) });
    setupApis.set(path, found);
  }
  return found;
}

const onboardingApi = backend.inDesktop() ? desktopOnboarding : sampleOnboarding();
const roadmapData = backend.inDesktop() ? desktopRoadmap : sampleRoadmap;
const discoveryApi = backend.inDesktop() ? desktopDiscovery : sampleDiscovery();
const designApi = backend.inDesktop() ? desktopDesign : sampleDesignApi();
const requirementsApi = localized(backend.inDesktop() ? desktopRequirements : sampleRequirements());

// In the browser preview, `?update` offers a release and `?updated=0.1.4` plays the first launch after one.
const previewQuery = new URLSearchParams(window.location.search);
const updateApi = backend.inDesktop() ? desktopUpdate : sampleUpdate({ available: previewQuery.has("update"), updatedFrom: previewQuery.get("updated") });
// `?convert` offers the conversion on sample data in the browser preview.
const convertApi = backend.inDesktop() ? desktopConvert : sampleConvert({ offer: previewQuery.has("convert") });
const RUNNING: BotStatus[] = ["thinking", "working", "paused", "waiting_for_po"];
const CUT_OFF = "Conclave Studio closed while this run was working. Its conversation is kept: continue it from Bot detail.";

/** Bots with a turn in progress, and bots whose turn a restart cut off. */
function turns(bots: Bots): { running: Role[]; interrupted: Role[] } {
  const all = Object.entries(bots) as [Role, BotLive][];
  return {
    running: all.filter(([, b]) => RUNNING.includes(b.status)).map(([r]) => r),
    interrupted: all.filter(([, b]) => b.status === "blocked" && b.action === t(CUT_OFF)).map(([r]) => r),
  };
}

// The splash shows when Studio starts as an app; `?splash` shows it in the browser preview.
const splashOnStart = backend.inDesktop() || previewQuery.has("splash") || (graphiteEnabled() && previewQuery.has("intro"));

/** Studio, under the splash it starts with. */
const languageReload = reloadedForLanguage();

type LaunchStatus = { ready: boolean; opening: string | null; firstLaunch: boolean };

export default function App() {
  const [status, setStatus] = useState<LaunchStatus>({ ready: false, opening: null, firstLaunch: false });
  const splash = useSplash(splashOnStart, status.ready);
  const required = useRequiredUpdate(updateApi);
  if (required.info) return <RequiredUpdate info={required.info} progress={required.progress} working={required.working} error={required.error} onInstall={required.install} />;
  const loading = required.checking || splash !== "off";
  const studio = !required.checking && <Studio onStatus={setStatus} introReady={splash === "off"} />;
  return (
    <>
      {graphiteEnabled() ? (
        <div className="graphite-launch-screen" data-loading={loading} inert={loading}>
          {studio}
        </div>
      ) : studio}
      {loading && <Splash opening={status.opening} leaving={splash === "leaving"} firstLaunch={status.firstLaunch} />}
    </>
  );
}

/** The window's language goes to the app once: switching it reloads the window. */
function useUiLanguage() {
  useEffect(() => {
    if (!backend.inDesktop()) return;
    backend.setUiLanguage(lang()).catch((e: unknown) => report(`the bots will not know the window's language: ${String(e)}`));
  }, []);
}

function Studio({ onStatus, introReady }: { introReady: boolean; onStatus: (status: LaunchStatus) => void }) {
  useUiLanguage();
  const { opened, projects, error, opening, pick, openNew, switchTo, close, forget, ready, adopt, reopen, clearError } = useRepo();
  const path = opened?.path;
  const [discoveryQuestionFocus, focusDiscoveryQuestion] = useState(0);
  const [discoveryBoard, setDiscoveryBoard] = useState<string>();
  const [view, setView] = useView(path);
  const currentView = useRef(view);
  currentView.current = view;
  const { stage, setStage, starting, setStarting, addRepo, toDiscovery, toDesign, created, leaveDiscovery } = useStage(path, pick, openNew, setView);
  const onLive = useRef<((before: Bots, env: Envelope) => void) | null>(null);
  const bots = useBots(path, onLive);
  const history = useHistory(path, SAMPLE_HISTORY);
  // The setup screen opens on start when no runtime is ready, and from a blocked bot.
  const [setup, setSetup] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [onboarding, endOnboarding] = useOnboarding(setFailure);
  const [homeGuide, setHomeGuide] = useState(false);
  const openLink = (url: string) => backend.openLink(url).catch((e: unknown) => setFailure(String(e)));
  // What the PO sees as an error also goes to the log, to read after the banner is gone.
  useEffect(() => {
    if (failure) report(failure);
  }, [failure]);
  useEffect(() => {
    if (error) report(error);
  }, [error]);
  const [accounts, setAccounts] = useState<RuntimeCheck[]>([]);
  useEffect(() => {
    if (!backend.inDesktop()) return;
    api.setupCheck().then(
      (checks) => {
        setAccounts(checks);
        setSetup(!checks.some((c) => c.installed && c.logged_in));
      },
      () => setSetup(true),
    );
  }, []);
  // Leaving the runtimes screen may follow a sign-in: read the accounts again for the meters.
  const leaveSetup = () => {
    setSetup(false);
    api.setupCheck().then(setAccounts, (e: unknown) => setFailure(String(e)));
  };
  const runtimes = useRuntimes(path, view);
  const onRequirements = "screen" in view && view.screen === "requirements";
  const attention = useAttention(path, onRequirements);
  const [searching, setSearching] = useSearch();
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [explorer, setExplorer] = useState<{ checkout: string; document?: string; trigger: HTMLElement; request: number } | null>(null);
  const explorerButton = useRef<HTMLButtonElement>(null);
  const sprint = useActiveSprint(path, opened?.board.cards.length ?? 0);
  const [now, setNow] = useState(() => (backend.inDesktop() ? Date.now() : SAMPLE_NOW));
  const showGuide = useCallback(() => setView({ screen: "guide" }), [setView]);
  const cards = opened?.board.cards ?? NO_CARDS;
  const activity = opened?.board.activity ?? NO_ACTIVITY;
  const discoveryStarted = !!path && discoveryMark.get(path);
  const discoveryOpen = discoveryStarted || (stage?.path === path && stage?.kind === "discovery");
  const returnToDiscovery = useCallback(() => {
    setDiscoveryBoard(undefined);
    setView({ screen: "board" });
    focusDiscoveryQuestion((previous) => previous + 1);
  }, [setView]);
  function approvalExecution(request: PermissionRequest): ExecutionFocus {
    const task = cards.filter(({ stage, holder }) => stage === "code" && holder === request.role);
    return executionFor(request, history, task.length === 1 ? task[0].id : undefined);
  }

  function openPermission(request: PermissionRequest, returnToWizard = false) {
    const logged = permissionRecord(request, history)?.execution;
    const execution = permissionMatches(request, bots[request.role]) ? approvalExecution(request) : undefined;
    setFailure(null);
    setView({ screen: "inbox", decisionId: requestKey(request.role, request.id, "approval"), decisionFocusAt: Date.now(),
      permission: request, execution: logged?.startedAt !== undefined ? logged : execution, returnToWizard });
  }

  function go(target: Target) {
    if ("permission" in target) openPermission(target.permission);
    else if ("document" in target) open(target.document);
    else setView(target);
  }

  function onApproved(request: PermissionRequest) {
    if (currentView.current !== view) return;
    const focused = "screen" in view && view.screen === "inbox" && view.permission?.role === request.role &&
      view.permission.id === request.id && view.permission.sessionId === request.sessionId;
    if (focused && view.returnToWizard) returnToDiscovery();
    else setView({ screen: "operations", execution: (focused && view.execution) || approvalExecution(request) });
  }

  const redirectDecisionNotice = (notice: Notice) => {
    const request = notice.pending && "request" in notice.pending ? notice.pending.request : undefined;
    if (!request) return false;
    const live = bots[notice.from];
    if (notice.approval) {
      openPermission({ role: notice.from, id: request, sessionId: notice.approval.sessionId },
        discoveryStarted && notice.from === "pm");
      return true;
    }
    if (discoveryStarted && notice.from === "pm" && live?.question?.requestId === request) {
      returnToDiscovery();
      return true;
    }
    if (live?.question?.requestId !== request) return false;
    setView({ screen: "inbox", decisionId: requestKey(notice.from, request, "question"), decisionFocusAt: Date.now() });
    return true;
  };
  const notices = useNotices(path, cards, activity, bots, now, go, redirectDecisionNotice, history);
  onLive.current = notices.onEvent;
  const next = useNextSteps(path, cards, activity, bots, api, go, setFailure);
  const section = useGuide(showGuide);
  const convert = useConvert(path, opened?.board.initialized ?? false, convertApi, reopen);

  useEffect(() => {
    if (!backend.inDesktop()) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const started = onboarding !== undefined && (onboarding || opened !== undefined) && !opening;
  const openingName = opening ? name(opening) : null;
  const firstLaunch = Boolean(onboarding) && !languageReload;
  useEffect(() => onStatus({ ready: started, opening: openingName, firstLaunch }), [onStatus, started, openingName, firstLaunch]);

  if (onboarding === undefined) return <Opening name={null} />;
  if (convert.state.phase === "running") {
    const run = convert.state.run;
    return <ConvertScreen run={run} repo={name(run.path)} onRetry={() => void convert.start(run.path, run.total)} onGiveUp={() => convert.giveUp().catch((e: unknown) => setFailure(String(e)))} />;
  }
  if (onboarding) {
    const done = (repo: Opened | null, list: Project[], next?: "map" | "discovery") => {
      adopt(repo, list);
      endOnboarding();
      leaveSetup();
      if (repo && next) setStage({ path: repo.path, kind: next, inputs: [] });
    };
    return <Onboarding api={onboardingApi} account={backend.inDesktop() ? studioAccount : undefined} requirements={requirementsApi} discovery={discoveryApi} state={onboarding} introReady={introReady} intro={!graphiteEnabled() && (backend.inDesktop() || previewQuery.has("intro"))} onDone={done} />;
  }
  if (setup) {
    return (
      <ApiContext.Provider value={api}>
        <SetupScreen onContinue={leaveSetup} />
      </ApiContext.Provider>
    );
  }
  const loading = opening ? <Opening name={name(opening)} /> : null;
  if (starting) {
    const choose = () => pick((added) => (setStarting(false), setStage({ path: added, kind: "map", inputs: [] })));
    return (
      <div className="relative h-full">
        {loading}
        <StartPage onBack={() => setStarting(false)} busy={created.busy} error={created.error ?? error} recent={projects} onChoose={choose} onRecent={(at) => (setStarting(false), switchTo(at))} onCreate={created.create} />
      </div>
    );
  }
  if (opened === undefined) return <Opening name={null} />;
  if (opened === null) {
    return (
      <div className="relative h-full">
        {loading}
        <UpdateLayer api={updateApi} running={[]} interrupted={[]} onOpenBot={() => {}} onNotes={() => openLink(LINKS.release)} now={Date.now} />
        {homeGuide ? (
          <HomeGuide onBack={() => setHomeGuide(false)} />
        ) : (
          <Home onOpen={addRepo} onNew={() => setStarting(true)} error={error} projects={projects} onSwitch={switchTo} onForget={forget} onGuide={() => setHomeGuide(true)} onLink={openLink} />
        )}
      </div>
    );
  }

  const repo = name(opened.path);
  const inbox = opened.board.cards.filter((c) => c.needs_you).length + Object.values(bots).filter((b) => b?.approval || b?.question).length;
  const documentView = "document" in view ? taskReference(view.document) : undefined;
  const open = (id: string) => {
    const task = taskReference(id);
    setView(task ? { document: task.spec, task: task.task } : { document: id });
  };
  const executionArtifact = "screen" in view ? view.execution?.artifact : undefined;
  const executionTask = executionArtifact && taskReference(executionArtifact)
    ? cards.find((card) => card.id === executionArtifact) : undefined;
  const openTaskExecution = (card: BoardCard) => {
    const role = card.implementer ?? card.holder;
    setView({ screen: "operations", execution: taskExecution(history, card.id, role) });
  };
  const boardExplorer = graphiteEnabled() && backend.inDesktop();
  const activeExplorer = explorer?.checkout === opened.path ? explorer : null;
  const closeExplorer = (returnFocus = true) => {
    const trigger = activeExplorer?.trigger;
    setExplorer(null);
    if (returnFocus) requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
      else explorerButton.current?.focus();
    });
  };
  const showExplorer = (trigger: HTMLElement, document?: string) => setExplorer((previous) => ({
    checkout: opened.path, document, trigger, request: (previous?.request ?? 0) + 1,
  }));
  const tourPlace = (place: TourPlace) => {
    if ("document" in place) setView(opened.board.cards[0] ? { document: opened.board.cards[0].id } : { screen: "documents" });
    else setView(place);
  };
  const focusComposer = () => setTimeout(() => document.getElementById("composer")?.focus(), 0);
  const pauseAll = (paused: boolean) => api.setPaused(null, paused).then(() => setFailure(null), (e: unknown) => setFailure(String(e)));
  // The board shows its own errors under the toolbar; elsewhere they go in the banner.
  const onBoard = "screen" in view && view.screen === "board";
  const onMap = stage?.path === opened.path && stage.kind === "map";
  const onDesign = onBoard && !onMap && ((stage?.path === opened.path && stage.kind === "design") || designMark.get(opened.path));
  const onDiscovery = onBoard && !onMap && !onDesign && discoveryOpen && discoveryBoard !== path;
  const immersiveDiscovery = graphiteEnabled() && onDiscovery;
  const notice = failure ?? (onBoard ? null : error);
  const dismiss = () => {
    setFailure(null);
    clearError();
  };
  return (
    <ApiContext.Provider value={api}>
      <NoticesContext.Provider value={notices}>
      <div className="studio-workspace relative flex h-full">
        {graphiteEnabled() && (
          <div className="absolute inset-x-0 top-0">
            <GraphiteTitleBar
              title={immersiveDiscovery ? t("Discovery · {0}", repo) : "Conclave Studio"}
              section={repo}
              actions={discoveryOpen && !onDiscovery ? (
                <button type="button" className="graphite-section studio-discovery-nav" onClick={returnToDiscovery}>
                  {t("Back to Discovery")}
                </button>
              ) : undefined}
            />
          </div>
        )}
        <NoticeToasts />
        <ConvertLayer
          state={convert.state}
          repo={repo}
          onConvert={(scan) => void convert.start(opened.path, scan.pending)}
          onLater={convert.later}
          onNever={() => convert.never().catch((e: unknown) => setFailure(String(e)))}
          onAnswer={() => {
            convert.close();
            setView({ screen: "inbox" });
          }}
          onChanges={() => {
            convert.close();
            setView({ screen: "documents" });
          }}
          onClose={convert.close}
        />
        {notice && (
          <p role="alert" onClick={dismiss} className="absolute top-2 left-1/2 z-10 -translate-x-1/2 cursor-pointer rounded-lg border border-bad bg-surface px-3 py-1.5 text-xs text-bad">
            {notice}
          </p>
        )}
        {loading}
        <UpdateLayer api={updateApi} {...turns(bots)} onOpenBot={(bot) => setView({ bot })} onNotes={() => openLink(LINKS.release)} now={Date.now} />
        {searching && <SearchPalette onOpen={open} onClose={() => setSearching(false)} />}
        {/* The tour's welcome waits until the PO answers the conversion dialog. */}
        {!immersiveDiscovery && opened.board.initialized && convert.state.phase !== "offer" && <TourLayer go={tourPlace} onIdea={focusComposer} />}
        {!onDiscovery && <Sidebar
          repo={repo}
          path={opened.path}
          projects={projects}
          onSwitch={switchTo}
          onAdd={addRepo}
          onForget={forget}
          onClose={close}
          inbox={inbox}
          bots={bots}
          screen={"screen" in view ? view.screen : "document" in view ? "documents" : null}
          onNavigate={(screen) => setView({ screen })}
          bot={"bot" in view ? view.bot : null}
          onOpenBot={(bot) => setView({ bot })}
          onPauseAll={pauseAll}
          onSetup={() => setSetup(true)}
          runtimes={runtimes}
          accounts={accounts}
          now={now}
          attention={attention}
          onLogs={() => requirementsApi.openLogs().catch((e: unknown) => setFailure(String(e)))}
        />}
        {"screen" in view && view.screen === "guide" ? (
          <GuideScreen repo={repo} section={section} onBack={() => setView({ screen: "board" })} onTour={() => startTour(0)} />
        ) : "screen" in view && view.screen === "shortcuts" ? (
          <ShortcutsScreen repo={repo} onBack={() => setView({ screen: "board" })} />
        ) : "screen" in view && view.screen === "appearance" ? (
          <AppearanceScreen key={opened.path} repo={repo} />
        ) : onRequirements ? (
          <RequirementsScreen api={requirementsApi} repo={repo} onSetup={() => setView({ screen: "board" })} />
        ) : onMap ? (
          <DocMapScreen key={opened.path} api={discoveryApi} repo={repo} onDiscovery={(inputs) => toDiscovery(opened.path, inputs)} onContinue={() => setStage(null)} />
        ) : onDesign ? (
          <Design key={opened.path} api={designApi} bots={bots} started={designMark.get(opened.path)} onStarted={() => designMark.set(opened.path)} onBoard={() => leaveDiscovery(opened.path, { screen: "board" })} />
        ) : onDiscovery ? (
          <div className="studio-discovery-shell">
            {discoveryMark.get(opened.path) && (
              <DiscoveryAccess onNavigate={(screen) => {
                if (screen === "board") setDiscoveryBoard(opened.path);
                setView({ screen });
              }} />
            )}
            <Discovery
              key={opened.path}
              api={discoveryApi}
              projectPath={opened.path}
              bots={bots}
              history={history}
              questionFocus={discoveryQuestionFocus}
              started={discoveryMark.get(opened.path)}
              inputs={stage?.inputs ?? []}
              onStarted={() => discoveryMark.set(opened.path)}
              onBoard={() => leaveDiscovery(opened.path, { screen: "board" })}
              onInbox={() => leaveDiscovery(opened.path, { screen: "inbox" })}
              onRoadmap={() => leaveDiscovery(opened.path, { screen: "roadmap" })}
              onDesign={() => toDesign(opened.path)}
              onPermission={(request) => openPermission(request, true)}
            />
          </div>
        ) : !opened.board.initialized ? (
          <SetupWizard key={opened.path} api={setupFor(opened.path)} repo={repo} onDone={(board, next) => {
            ready(board);
            if (next === "idea") focusComposer();
            if (next === "tour") setTimeout(() => startTour(0), 0);
          }} />
        ) : "bot" in view ? (
          <BotScreen key={view.bot} role={view.bot} live={bots[view.bot]} cards={opened.board.cards} activity={opened.board.activity} history={history} now={now} onSetup={() => setSetup(true)} onAssignments={() => setView({ screen: "inbox" })} onPermission={openPermission} />
        ) : "document" in view ? (
          <DocumentScreen
            key={`${view.document}:${view.task ?? ""}`}
            id={documentView?.spec ?? view.document}
            task={view.task ?? documentView?.task}
            focusReady={introReady}
            repo={repo}
            bots={bots}
            history={history}
            onSprints={() => setView({ screen: "sprints" })}
            architecture={view.architecture}
            canRequestArchitectureChanges={opened.board.cards.some((card) => card.id === view.document && card.holder === "po" && card.stage === "spec")}
            onArchitecture={backend.inDesktop() ? (scenario) => setView({ document: view.document, architecture: { scenario } }) : undefined}
            onCloseArchitecture={() => setView({ document: view.document })}
            onArchitectureAdr={(adr, scenario) => setView({ document: adr, architectureReturn: { spec: view.document, route: { scenario } } })}
            onReturnToArchitecture={view.architectureReturn ? () => {
              const from = view.architectureReturn;
              if (from) setView({ document: from.spec, architecture: from.route });
            } : undefined}
          />
        ) : view.screen === "operations" && view.execution ? (
          <ExecutionRun key={JSON.stringify(view.execution)} focus={view.execution} live={bots[view.execution.role]} history={history}
            task={executionTask}
            onReview={executionTask?.stage === "review" && executionTask.needs_you
              ? () => setView({ screen: "inbox", decisionId: executionTask.id, decisionFocusAt: Date.now() }) : undefined}
            onSpec={executionArtifact && taskReference(executionArtifact) ? () => open(executionArtifact) : undefined}
            onQuestion={(role, id) => setView({ screen: "inbox", decisionId: requestKey(role, id, "question"), decisionFocusAt: Date.now() })}
            onPermission={openPermission} onBack={() => setView({ screen: "operations" })} />
        ) : view.screen === "operations" ? (
          <OperationsRoom key={opened.path} checkout={opened.path} repo={repo} now={now} bots={bots}
            history={history} activity={opened.board.activity}
            onDocument={(doc) => doc.id ? open(doc.id) : setView({ screen: "documents", operationsFile: doc })}
            onInbox={(decision) => {
              if (decision.kind === "agent" && decision.requestKind === "approval") {
                openPermission({ role: decision.role, id: decision.request, sessionId: decision.sessionId },
                  discoveryStarted && decision.role === "pm");
              } else if (discoveryStarted && decision.kind === "agent" && decision.role === "pm" &&
                  bots.pm?.question?.requestId === decision.request) {
                returnToDiscovery();
              } else {
                const decisionId = decision.kind === "artifact" ? decision.id : requestKey(decision.role, decision.request, decision.requestKind);
                setView({ screen: "inbox", decisionId, decisionFocusAt: Date.now() });
              }
            }}
            onModels={() => setView({ screen: "models" })}
            onPendingInbox={() => setView({ screen: "inbox" })}
            onDiscovery={discoveryOpen ? returnToDiscovery : undefined}
          />
        ) : view.screen === "inbox" ? (
          <InboxScreen key={`${opened.path}:${view.decisionFocusAt ?? ""}`} now={now} onOpen={open} bots={bots} history={history} activity={opened.board.activity} excludeDiscoveryPm={discoveryStarted} initialDecision={view.decisionId} focusedPermission={view.permission} permissionArtifact={view.execution?.artifact} onApproved={onApproved}
            onReturnToExecution={(execution) => {
              const focus = execution?.startedAt !== undefined ? execution : view.execution;
              setView({ screen: "operations", execution: focus });
            }} />
        ) : view.screen === "documents" ? (
          view.operationsFile
            ? <OperationsDocument key={view.operationsFile.path} checkout={opened.path} file={view.operationsFile} onBack={() => setView({ screen: "operations" })} />
            : <DocumentsScreen onOpen={open} />
        ) : view.screen === "roadmap" ? (
          <RoadmapScreen key={opened.path} data={roadmapData} repo={repo} onSprints={() => setView({ screen: "sprints" })} onDocuments={() => setView({ screen: "documents" })} />
        ) : view.screen === "sprints" ? (
          <SprintsScreen key={opened.path} cards={opened.board.cards} onOpen={open} now={now} onRoadmap={() => setView({ screen: "roadmap" })} />
        ) : view.screen === "security" ? (
          <SecurityScreen key={opened.path} repo={repo} checkout={opened.path} />
        ) : view.screen === "slop" ? (
          <SlopScreen key={opened.path} repo={repo} />
        ) : view.screen === "team" ? (
          <TeamScreen onOpenBot={(bot) => setView({ bot })} onSetup={() => setSetup(true)} onModels={() => setView({ screen: "models" })} />
        ) : view.screen === "models" ? (
          <ModelsScreen bots={bots} />
        ) : view.screen === "flow" ? (
          <FlowScreen activity={opened.board.activity} history={history} bots={bots} now={now} repo={repo} pending={inbox} onOpen={open} onInbox={() => setView({ screen: "inbox" })} onPermission={openPermission} onPauseAll={pauseAll} steps={next.steps} onStep={next.act} onDismissStep={next.dismiss} />
        ) : (
          <>
            <main className="flex min-w-0 flex-1 flex-col" data-files-open={activeExplorer ? true : undefined}>
              <Toolbar title={t("Team board")} description={t("Follow work from idea to review and see what needs your decision.")} breadcrumb={sprint ? `${repo} / ${sprint.id}` : repo}>
                <Segmented label={t("Layout")} value={layout} onChange={setLayout} options={[["board", t("Board")], ["list", t("List")]]} />
                <SearchField />
                {boardExplorer && <button ref={explorerButton} type="button" className="studio-support-button studio-explorer-trigger"
                  aria-expanded={Boolean(activeExplorer)} onClick={(event) => {
                    if (activeExplorer) closeExplorer();
                    else showExplorer(event.currentTarget);
                  }}><FolderClosed size={15} />{t("Files")}</button>}
                <NewIdea onClick={() => document.getElementById("composer")?.focus()} />
              </Toolbar>
              {error && (
                <p role="alert" className="border-b border-line bg-bad-soft px-6 py-1.5 text-xs text-bad">
                  {error}
                </p>
              )}
              <div className={graphiteEnabled() ? "graphite-board-workspace" : "flex min-h-0 flex-1"}>
                <BoardView
                  cards={opened.board.cards}
                  onTaskExecution={openTaskExecution}
                  focusedTask={view.screen === "board" ? view.boardTask : undefined}
                  onTaskFocused={() => {
                    if (view.screen === "board" && view.boardTask) setView({ screen: "board" });
                  }}
                  onOpen={open}
                  onReveal={boardExplorer ? (id, trigger) => showExplorer(trigger, id) : undefined}
                  bots={bots}
                  layout={layout}
                  taskControls={{ block: opened.board.start_block, checkout: opened.path, onStarted: (id, role, notBefore) => {
                    if (currentView.current === view) setView({ screen: "operations", execution: { role, artifact: id, notBefore } });
                  } }}
                  sprint={sprint}
                  now={now}
                  banner={<NextStepCard steps={next.steps} now={now} onDo={next.act} onAsk={(bot) => setView({ bot })} onDismiss={next.dismiss} onCopy={next.copy} />}
                />
                {graphiteEnabled() ? (
                  <div className="graphite-board-dock">
                    <ActivityFeed activity={opened.board.activity} conversation={history} now={now} bots={bots} onSend={(text) => api.runBot("pm", text)} />
                    <LatestHandoffs activity={opened.board.activity} now={now} onFlow={() => setView({ screen: "flow" })} />
                  </div>
                ) : (
                  <ActivityFeed activity={opened.board.activity} now={now} bots={bots} onSend={(text) => api.runBot("pm", text)} />
                )}
              </div>
            </main>
            {activeExplorer && boardExplorer && <ExplorerDrawer
              key={`${activeExplorer.checkout}:${activeExplorer.request}`} repo={repo} checkout={opened.path}
              startDocument={activeExplorer.document} onClose={() => closeExplorer()}
              onOpen={(id) => { closeExplorer(false); open(id); }}
            />}
          </>
        )}
      </div>
      </NoticesContext.Provider>
    </ApiContext.Provider>
  );
}


function DiscoveryAccess({ onNavigate }: { onNavigate: (screen: Screen) => void }) {
  const [open, setOpen] = useState(false);
  const go = (screen: Screen) => { setOpen(false); onNavigate(screen); };
  return (
    <nav className="studio-discovery-access" aria-label={t("Discovery shortcuts")}>
      <button type="button" onClick={() => go("documents")}>{t("Documents")}</button>
      <button type="button" onClick={() => go("inbox")}>{t("Decision inbox")}</button>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger>{t("Workspace")}</PopoverTrigger>
        <PopoverContent align="end" className="studio-discovery-workspace-menu">
          <button onClick={() => go("board")}>{t("Team board")}</button>
          <button onClick={() => go("operations")}>{t("Operations room")}</button>
          <button onClick={() => go("flow")}>{t("Handoff flow")}</button>
          <button onClick={() => go("roadmap")}>{t("Roadmap")}</button>
          <button onClick={() => go("sprints")}>{t("Sprints")}</button>
          <button onClick={() => go("team")}>{t("Team settings")}</button>
          <button onClick={() => go("requirements")}>{t("Requirements")}</button>
          <button onClick={() => go("slop")}>{t("AI Slop")}</button>
          <button onClick={() => go("security")}>{t("AI Security")}</button>
          <button onClick={() => go("guide")}>{t("Instruction manual")}</button>
        </PopoverContent>
      </Popover>
      <NoticeBell />
    </nav>
  );
}
