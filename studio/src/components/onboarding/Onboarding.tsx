import { useCallback, useEffect, useState } from "react";
import { withRuntime } from "../../lib/models";
import { type OnboardingApi, ready } from "../../lib/onboarding";
import type { RequirementsApi } from "../../lib/requirements";
import { InstallFlow } from "../requirements/InstallFlow";
import type { SetupApi } from "../../lib/setup";
import { SetupWizard } from "../setup/SetupWizard";
import type { BotDef, OnboardingState, Opened, Project as Remembered, RepoInfo, Runtime, RuntimeCheck, ToolCheck } from "../../lib/types";
import { Frame } from "./Frame";
import { Project } from "./Project";
import { Runtimes } from "./Runtimes";
import { Team } from "./Team";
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

/** The folder chosen in step 3. */
function useProject(api: OnboardingApi, onError: (e: string | null) => void) {
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const pick = async () => {
    onError(null);
    const path = await api.pickFolder();
    if (!path) return;
    setInfo(await api.inspect(path));
  };
  return { info, pick: () => pick().catch((e: unknown) => onError(String(e))) };
}

interface OnboardingProps {
  api: OnboardingApi;
  /** Lets step 2 install a runtime that is missing. Without it the step only shows the command. */
  requirements?: RequirementsApi;
  /** The setup wizard of a repository, the same one Studio shows for any repository with no conclave config. */
  setup: (path: string) => SetupApi;
  state: OnboardingState;
  onDone: (opened: Opened, projects: Remembered[]) => void;
}

/** The four first-launch steps. Nothing is written to a repository before the setup wizard's "Set up conclave". */
export function Onboarding({ api, requirements, setup, state, onDone }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importPrevious, setImportPrevious] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [team, setTeam] = useState<BotDef[] | null>(null);
  const [installing, setInstalling] = useState<Runtime | null>(null);
  // A repository with no conclave config: the setup wizard runs before the team step.
  const [settingUp, setSettingUp] = useState<string | null>(null);
  const { checks, tools, reload } = useChecks(api, setError);
  const project = useProject(api, setError);
  const go = (to: number) => {
    setError(null);
    setStep(to);
  };
  // One action at a time: the buttons stay disabled until it settles, and a failure shows in the step.
  const run = (work: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    work().catch((e: unknown) => setError(String(e))).finally(() => setBusy(false));
  };
  const toTeam = async (repo: Opened) => {
    setOpened(repo);
    setSettingUp(null);
    setStep(3);
    setTeam(await api.team());
  };
  const start = () =>
    run(async () => {
      if (!project.info) return;
      // Back from the team step: the repository is already open and set up.
      if (opened?.path === project.info.path) return setStep(3);
      const repo = await api.start(project.info);
      if (project.info.initialized) await toTeam(repo);
      else setSettingUp(repo.path);
    });
  const setRuntime = (def: BotDef, runtime: Runtime) =>
    run(async () => {
      const saved = await api.saveBot(withRuntime(def, runtime));
      setTeam((all) => all?.map((d) => (d.role === saved.role ? saved : d)) ?? null);
    });
  const finish = () =>
    run(async () => {
      if (opened) onDone(opened, await api.finish(importPrevious));
    });
  const usable = (checks ?? []).filter(ready).map((c) => c.runtime);
  if (settingUp) {
    return <SetupWizard key={settingUp} api={setup(settingUp)} repo={project.info?.name ?? ""} embedded={{ onBack: () => setSettingUp(null) }} onDone={(board) => run(() => toTeam({ path: settingUp, board }))} />;
  }
  return (
    <Frame step={step} version={state.version}>
      {step === 0 && <Welcome onNext={() => go(1)} />}
      {step === 1 && <Runtimes api={api} checks={checks} tools={tools} error={error} onRetry={reload} onError={setError} onInstall={requirements ? setInstalling : undefined} onBack={() => go(0)} onNext={() => go(2)} />}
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
      {step === 2 && (
        <Project info={project.info} previous={state.previous} importPrevious={importPrevious} onImport={setImportPrevious} busy={busy} error={error} onPick={project.pick} onBack={() => go(1)} onNext={start} />
      )}
      {step === 3 && <Team repo={project.info?.name ?? ""} team={team} usable={usable} busy={busy} error={error} onRuntime={setRuntime} onBack={() => go(2)} onFinish={finish} />}
    </Frame>
  );
}
