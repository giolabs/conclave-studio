import { useCallback, useEffect, useState } from "react";
import { t } from "../../lib/i18n";
import type { OnboardingApi } from "../../lib/onboarding";
import type { RequirementsApi } from "../../lib/requirements";
import { InstallFlow } from "../requirements/InstallFlow";
import type { OnboardingState, Opened, Project as Remembered, Runtime, RuntimeCheck, ToolCheck } from "../../lib/types";
import { FEATURE_PAGES, Features } from "./Features";
import { Frame } from "./Frame";
import { GetStarted } from "./GetStarted";
import { Intro } from "./Intro";
import { Runtimes } from "./Runtimes";
import { Welcome } from "./Welcome";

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
  /** Lets step 2 install a runtime that is missing. Without it the step only shows the command. */
  requirements?: RequirementsApi;
  state: OnboardingState;
  /** Play the animated intro before Welcome. Tests and previews of a single step leave it off. */
  intro?: boolean;
  /** The repository the PO opened, or null to land on Home. One with no conclave config gets the setup wizard next. */
  onDone: (opened: Opened | null, projects: Remembered[]) => void;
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
function useFinish(api: OnboardingApi, importPrevious: boolean, onDone: OnboardingProps["onDone"], onError: (e: string | null) => void) {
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
      onDone(opened, await api.finish(importPrevious));
    });
  const skip = () => run(async () => onDone(null, await api.finish(importPrevious)));
  return { busy, choose, skip };
}

/** The intro, then four first-launch steps. Nothing is written to a repository here: setup happens when a project is added. */
export function Onboarding({ api, requirements, state, intro = false, onDone }: OnboardingProps) {
  const [playing, setPlaying] = useState(intro);
  const [error, setError] = useState<string | null>(null);
  const [importPrevious, setImportPrevious] = useState(false);
  const [installing, setInstalling] = useState<Runtime | null>(null);
  const { checks, tools, reload } = useChecks(api, setError);
  const { step, page, go, back, next } = useSteps(setError);
  const { busy, choose, skip } = useFinish(api, importPrevious, onDone, setError);
  const endIntro = useCallback(() => setPlaying(false), []);
  if (playing) return <Intro onDone={endIntro} />;
  return (
    <Frame step={step} version={state.version}>
      {step === 0 && <Welcome onNext={() => go(1)} />}
      {step === 1 && <Runtimes api={api} checks={checks} tools={tools} error={error} onRetry={reload} onError={setError} onInstall={requirements ? setInstalling : undefined} onBack={back} onNext={next} />}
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
      {step === 3 && <GetStarted previous={state.previous} importPrevious={importPrevious} onImport={setImportPrevious} busy={busy} error={error} onChoose={choose} onBack={back} onSkip={skip} />}
    </Frame>
  );
}
