import { useEffect, useState } from "react";
import { ActivityFeed } from "./components/ActivityFeed";
import { BoardView } from "./components/BoardView";
import { BotScreen } from "./components/BotScreen";
import { DocumentScreen } from "./components/DocumentScreen";
import { FlowScreen } from "./components/FlowScreen";
import { InboxScreen } from "./components/InboxScreen";
import { OpenRepo } from "./components/OpenRepo";
import { SetupScreen } from "./components/SetupScreen";
import { type Screen, Sidebar } from "./components/Sidebar";
import { DocumentsScreen } from "./components/DocumentsScreen";
import { OPEN_SEARCH, SearchPalette } from "./components/SearchPalette";
import { SprintsScreen } from "./components/SprintsScreen";
import { TeamScreen } from "./components/TeamScreen";
import { NewIdea, SearchField, Toolbar } from "./components/Toolbar";
import { ApiContext, tauriApi } from "./lib/api";
import * as backend from "./lib/backend";
import { Segmented } from "./components/ui";
import { type Bots, reduce } from "./lib/bots";
import { sampleApi } from "./lib/sampleApi";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./lib/sample";
import type { Board, DocRow, Role } from "./lib/types";

interface Opened {
  path: string;
  board: Board;
}

/** The repo and board from the backend, or the sample board in a plain browser. */
function useRepo() {
  const [opened, setOpened] = useState<Opened | null | undefined>(backend.inTauri() ? undefined : { path: "~/sample/checkout-api", board: SAMPLE_BOARD });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!backend.inTauri()) return;
    let stop: (() => void) | undefined;
    (async () => {
      const path = await backend.repoPath();
      const board = path ? await backend.boardSnapshot() : null;
      setOpened(path && board ? { path, board } : null);
      stop = await backend.onBoard(
        (b) => setOpened((o) => (o ? { ...o, board: b } : o)),
        (message) => setError(message),
      );
    })().catch((e: unknown) => setError(String(e)));
    return () => stop?.();
  }, []);

  const pick = () => {
    setError(null);
    backend
      .pickRepo()
      .then((o) => o && setOpened(o))
      .catch((e: unknown) => setError(String(e)));
  };
  return { opened, error, pick };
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

/** The sprint the board names in its summary: the active one, if the repo has one. */
function useActiveSprint(cards: number): DocRow | undefined {
  const [sprint, setSprint] = useState<DocRow | undefined>();
  useEffect(() => {
    // A repo that cannot list its documents still shows its board, just without the sprint.
    api.documents().then((docs) => setSprint(docs.find((d) => d.kind === "sprint" && d.status === "active")), () => setSprint(undefined));
  }, [cards]);
  return sprint;
}

type View = { screen: Screen } | { document: string } | { bot: Role };

const api = backend.inTauri() ? tauriApi : sampleApi();

export default function App() {
  const { opened, error, pick } = useRepo();
  const [view, setView] = useState<View>({ screen: "board" });
  const [bots, setBots] = useState<Bots>({});

  useEffect(() => {
    if (!backend.inTauri()) return;
    let stop: (() => void) | undefined;
    backend.onBotEvent((env) => setBots((b) => reduce(b, env))).then((s) => (stop = s));
    return () => stop?.();
  }, []);
  // The setup screen opens on start when no runtime is ready, and from a blocked bot.
  const [setup, setSetup] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    if (!backend.inTauri()) return;
    api.setupCheck().then(
      (checks) => setSetup(!checks.some((c) => c.installed && c.logged_in)),
      () => setSetup(true),
    );
  }, []);
  const [searching, setSearching] = useSearch();
  const [layout, setLayout] = useState<"board" | "list">("board");
  const sprint = useActiveSprint(opened?.board.cards.length ?? 0);
  const [now, setNow] = useState(() => (backend.inTauri() ? Date.now() : SAMPLE_NOW));

  useEffect(() => {
    if (!backend.inTauri()) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (setup) {
    return (
      <ApiContext.Provider value={api}>
        <SetupScreen onContinue={() => setSetup(false)} />
      </ApiContext.Provider>
    );
  }
  if (opened === undefined) return null;
  if (opened === null) return <OpenRepo onOpen={pick} error={error} />;

  const repo = opened.path.split("/").filter(Boolean).pop() ?? opened.path;
  const inbox = opened.board.cards.filter((c) => c.needs_you).length + Object.values(bots).filter((b) => b?.approval).length;
  const open = (id: string) => setView({ document: id });
  const pauseAll = (paused: boolean) => api.setPaused(null, paused).then(() => setFailure(null), (e: unknown) => setFailure(String(e)));
  return (
    <ApiContext.Provider value={api}>
      <div className="relative flex h-full">
        {failure && (
          <p role="alert" onClick={() => setFailure(null)} className="absolute top-2 left-1/2 z-10 -translate-x-1/2 cursor-pointer rounded-[9px] border border-bad bg-surface px-3 py-1.5 text-xs text-bad">
            {failure}
          </p>
        )}
        {searching && <SearchPalette onOpen={open} onClose={() => setSearching(false)} />}
        <Sidebar
          repo={repo}
          path={opened.path}
          inbox={inbox}
          bots={bots}
          screen={"screen" in view ? view.screen : null}
          onNavigate={(screen) => setView({ screen })}
          bot={"bot" in view ? view.bot : null}
          onOpenBot={(bot) => setView({ bot })}
          onPauseAll={pauseAll}
          onSetup={() => setSetup(true)}
        />
        {"bot" in view ? (
          <BotScreen key={view.bot} role={view.bot} live={bots[view.bot]} cards={opened.board.cards} activity={opened.board.activity} now={now} onSetup={() => setSetup(true)} />
        ) : "document" in view ? (
          <DocumentScreen key={view.document} id={view.document} bots={bots} />
        ) : view.screen === "inbox" ? (
          <InboxScreen now={now} onOpen={open} bots={bots} activity={opened.board.activity} />
        ) : view.screen === "documents" ? (
          <DocumentsScreen onOpen={open} />
        ) : view.screen === "sprints" ? (
          <SprintsScreen cards={opened.board.cards} onOpen={open} />
        ) : view.screen === "team" ? (
          <TeamScreen onOpenBot={(bot) => setView({ bot })} onSetup={() => setSetup(true)} />
        ) : view.screen === "flow" ? (
          <FlowScreen activity={opened.board.activity} bots={bots} now={now} repo={repo} pending={inbox} onOpen={open} onInbox={() => setView({ screen: "inbox" })} onPauseAll={pauseAll} />
        ) : (
          <main className="flex min-w-0 flex-1 flex-col">
            <Toolbar title="Team board" breadcrumb={sprint ? `${repo} / ${sprint.id}` : repo}>
              <Segmented label="Layout" value={layout} onChange={setLayout} options={[["board", "Board"], ["list", "List"]]} />
              <SearchField />
              <NewIdea onClick={() => document.getElementById("composer")?.focus()} />
            </Toolbar>
            {error && (
              <p role="alert" className="border-b border-line bg-bad-soft px-6 py-1.5 text-xs text-bad">
                {error}
              </p>
            )}
            <div className="flex min-h-0 flex-1">
              <BoardView cards={opened.board.cards} onOpen={open} bots={bots} layout={layout} sprint={sprint} now={now} />
              <ActivityFeed activity={opened.board.activity} now={now} bots={bots} onSend={(text) => api.runBot("pm", text)} />
            </div>
          </main>
        )}
      </div>
    </ApiContext.Provider>
  );
}
