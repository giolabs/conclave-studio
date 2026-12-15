import { useCallback, useEffect, useState } from "react";
import { clearLanguageReload, reloadedForLanguage, t } from "../../lib/i18n";
import type { OnboardingApi } from "../../lib/onboarding";
import type { RequirementsApi } from "../../lib/requirements";
import { InstallFlow } from "../requirements/InstallFlow";
import type { OnboardingState, Opened, Project as Remembered, Runtime, RuntimeCheck, ToolCheck } from "../../lib/types";
import { FEATURE_PAGES, Features } from "./Features";
import { Frame } from "./Frame";
import { GetStarted } from "./GetStarted";
import { StartProject } from "../start/StartProject";
import { type DiscoveryApi, sampleDiscovery } from "../../lib/discovery";
import { Intro } from "./Intro";
import { Runtimes } from "./Runtimes";
import { Welcome } from "./Welcome";
import { graphiteEnabled } from "../graphite/TitleBar";
import type { StudioAccountApi } from "../../data/account";
import { StudioSignIn } from "./StudioSignIn";
import { GraphiteWelcome } from "./GraphiteWelcome";

/** The runtime and tool checks, read on mount, on demand, and when the window gets focus back from Terminal. */
function useChecks(api: OnboardingApi, onError: (e: string) => void) {
  const [checks, setChecks] = useState<RuntimeCheck[] | null>(null);
  const [tools, setTools] = useState<ToolCheck[] | null>(null);
  const reload = useCallback(() => {
    const fail = (e: unknown) => onError(String(e));
    api.runtimes().then(setChecks, fail);
    api.tools().then(setTools, fail);
  }, [api, onError]);
  useEffect(() => {
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  return { checks, tools, reload };
}

interface OnboardingProps {
  api: OnboardingApi;
  account?: StudioAccountApi;
  /** Lets step 2 install a runtime that is missing. Without it the step only shows the command. */
  requirements?: RequirementsApi;
  state: OnboardingState;
  /** Play the animated intro before Welcome. Tests and previews of a single step leave it off. */
  intro?: boolean;
  introReady?: boolean;
  /** Creates a new project and reads the folder new projects go in. */
  discovery?: DiscoveryApi;
  /**
   * The repository the PO opened, or null to land on Home, and where it goes next: the
   * document map for a repository they had, the discovery for a new project.
   */
  onDone: (opened: Opened | null, projects: Remembered[], next?: "map" | "discovery") => void;
}

/** Step 3 has several pages; Back and Next walk them before leaving the step. */
function useSteps(onError: (e: string | null) => void) {
  const [step, setStep] = useState(0);
  const [page, setPage] = useState(0);
  const go = (to: number, toPage = 0) => {
    onError(null);
    setStep(to);
    setPage(toPage);
  };
  const back = () => (step === 2 && page > 0 ? setPage(page - 1) : go(step - 1, step === 3 ? FEATURE_PAGES - 1 : 0));
  const next = () => (step === 2 && page < FEATURE_PAGES - 1 ? setPage(page + 1) : go(step + 1));
  return { step, page, go, back, next };
}

/** Open the chosen repository and end onboarding; a folder that is not a git repository stays on the step with an error. */
function useFinish(api: OnboardingApi, discovery: DiscoveryApi, importPrevious: boolean, onDone: OnboardingProps["onDone"], onError: (e: string | null) => void) {
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<void>) => {
    onError(null);
    setBusy(true);
    work().catch((e: unknown) => onError(String(e))).finally(() => setBusy(false));
  };
  const choose = () =>
    run(async () => {
      const path = await api.pickFolder();
      if (!path) return;
      const info = await api.inspect(path);
      if (!info.is_git) return onError(t("{0} is not a git repository. Run git init in it, or choose another folder.", info.name));
      const opened = await api.open(info.path);
      onDone(opened, await api.finish(importPrevious), "map");
    });
  const create = (parent: string, name: string, git: boolean) =>
    run(async () => {
      const path = await discovery.createProject(parent, name, git);
      const opened = await api.open(path);
      onDone(opened, await api.finish(importPrevious), "discovery");
    });
  const skip = () => run(async () => onDone(null, await api.finish(importPrevious)));
  return { busy, choose, create, skip };
}

/** The intro, then four first-launch steps. Nothing is written to a repository here: setup happens when a project is added. */
export function Onboarding({ api, account, requirements, discovery = sampleDiscovery(), state, intro = false, introReady = true, onDone }: OnboardingProps) {
  const [configuredAccount, setConfiguredAccount] = useState<StudioAccountApi>();
  useEffect(() => {
    if (!account) return;
    let active = true;
    void account.status().then(
      (status) => { if (active && status.providers.length > 0) setConfiguredAccount(account); },
      () => { if (active) setConfiguredAccount(undefined); },
    );
    return () => { active = false; };
  }, [account]);
  const canSignIn = account !== undefined && configuredAccount === account;
  const [signIn, setSignIn] = useState(false);
  const [viaSignIn, setViaSignIn] = useState(false);
  const [languageChanged] = useState(reloadedForLanguage);
  const [playing, setPlaying] = useState(intro && !languageChanged);
  useEffect(() => { if (languageChanged) clearLanguageReload(); }, [languageChanged]);
  const [error, setError] = useState<string | null>(null);
  const [importPrevious, setImportPrevious] = useState(false);
  const [installing, setInstalling] = useState<Runtime | null>(null);
  const { checks, tools, reload } = useChecks(api, setError);
  const { step, page, go, back, next } = useSteps(setError);
  const { busy, choose, create, skip } = useFinish(api, discovery, importPrevious, onDone, setError);
  const endIntro = useCallback(() => setPlaying(false), []);
  const welcomeNext = () => canSignIn ? setSignIn(true) : go(1);
  if (signIn && canSignIn && account) {
    return <StudioSignIn api={account} onBack={() => setSignIn(false)} onNext={() => { setSignIn(false); setViaSignIn(true); go(1); }} />;
  }
  return (
    <Frame step={step} version={state.version}>
      {playing && introReady && <Intro onDone={endIntro} />}
      {step === 0 && (graphiteEnabled() ? <GraphiteWelcome languageChanged={languageChanged} onContinueLocally={() => { setViaSignIn(false); go(1); }} onSignIn={canSignIn ? () => setSignIn(true) : undefined} busy={busy} error={error} /> : <Welcome onNext={welcomeNext} />)}
      {step === 1 && <Runtimes api={api} checks={checks} tools={tools} error={error} onRetry={reload} onError={setError} onInstall={requirements ? setInstalling : undefined} onBack={viaSignIn ? () => setSignIn(true) : back} onNext={next} />}
      {requirements && installing && (
        <InstallFlow
          api={requirements}
          tool={installing}
          recheck={() => {
            reload();
            return requirements.check();
          }}
          onClose={() => setInstalling(null)}
        />
      )}
      {step === 2 && <Features page={page} onBack={back} onNext={next} />}
      {step === 3 && (
        <StartProject api={discovery} eyebrow={t("You're set up")} title={t("Start your first project")} busy={busy} error={error} onChoose={choose} onCreate={create}>
          <GetStarted previous={state.previous} importPrevious={importPrevious} onImport={setImportPrevious} busy={busy} onBack={back} onSkip={skip} />
        </StartProject>
      )}
    </Frame>
  );
}
