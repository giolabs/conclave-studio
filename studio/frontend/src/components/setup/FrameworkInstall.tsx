import { CircleCheck, Copy, LoaderCircle, ShieldCheck, CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { SetupApi } from "../../lib/setup";
import type { InstallPlan } from "../../lib/types";
import { t } from "../../lib/i18n";

export type InstallState = "idle" | "running" | "done" | "failed";

export interface Install {
  plan: InstallPlan | null;
  method: string | null;
  state: InstallState;
  lines: string[];
  error: string | null;
}

/** The install of the framework picked on step 2: its plan, then its run. */
export function useFrameworkInstall(api: SetupApi, framework: string | null) {
  const [install, setInstall] = useState<Install>({ plan: null, method: null, state: "idle", lines: [], error: null });
  const patch = (change: Partial<Install>) => setInstall((i) => ({ ...i, ...change }));
  useEffect(() => {
    setInstall({ plan: null, method: null, state: "idle", lines: [], error: null });
    if (!framework) return;
    api.plan(framework).then(
      (plan) => patch({ plan, method: plan.methods.find((m) => m.recommended)?.id ?? null }),
      (e: unknown) => patch({ error: String(e) }),
    );
  }, [api, framework]);
  const run = async (): Promise<boolean> => {
    if (!framework || !install.method) return false;
    patch({ state: "running", lines: [], error: null });
    const addLine = (line: string) => setInstall((i) => ({ ...i, lines: [...i.lines.slice(-200), line] }));
    try {
      const ok = await api.run(framework, install.method, addLine);
      patch({ state: ok ? "done" : "failed" });
      return ok;
    } catch (e) {
      patch({ state: "failed", error: String(e) });
      return false;
    }
  };
  const terminal = () => {
    if (framework && install.method) api.terminal(framework, install.method).catch((e: unknown) => patch({ error: String(e) }));
  };
  return { install, run, terminal, choose: (method: string) => patch({ method }), stop: () => api.stop() };
}

function Log({ install }: { install: Install }) {
  const running = install.state === "running";
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="flex items-center gap-2 text-sm font-medium">
        {running ? <LoaderCircle size={15} className="text-primary-text motion-safe:animate-spin" /> : install.state === "done" ? <CircleCheck size={15} className="text-ok" /> : <CircleAlert size={15} className="text-bad" />}
        {running ? t("Installing…") : install.state === "done" ? t("Installed and set up") : t("The install failed")}
      </p>
      <pre aria-label={t("Install output")} className="max-h-40 overflow-y-auto rounded-lg border border-line bg-subtle px-3 py-2 font-mono text-[11.5px] leading-5 text-ink-2">
        {install.lines.join("\n") || " "}
      </pre>
      {install.state === "failed" && <p className="text-xs text-ink-2">{t("Run the command yourself in Terminal, or pick None and add a framework later.")}</p>}
    </div>
  );
}

/** Under the picked framework: the methods this Mac can use, the exact command, and the run. */
export function InstallPanel({ install, onChoose, onTerminal }: { install: Install; onChoose: (method: string) => void; onTerminal: () => void }) {
  const { plan, method } = install;
  if (!plan) return install.error ? <p role="alert" className="bg-surface px-4 py-3 text-xs text-bad">{install.error}</p> : null;
  const chosen = plan.methods.find((m) => m.id === method);
  return (
    <div className="flex flex-col gap-2.5 border-t border-line bg-surface px-4 py-3">
      {!chosen ? (
        <p className="flex items-center gap-2 text-xs text-ink"><CircleAlert size={14} className="shrink-0 text-needs-po" />{plan.summary}</p>
      ) : install.state !== "idle" ? (
        <Log install={install} />
      ) : (
        <>
          <div role="radiogroup" aria-label={t("Install with")} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-ink-2">{t("Install with")}</span>
            {plan.methods.map((m) => (
              <button key={m.id} role="radio" aria-checked={m.id === method} onClick={() => onChoose(m.id)} className={`h-7 rounded-full border px-3 font-medium ${m.id === method ? "border-line-strong bg-surface text-ink" : "border-transparent text-ink-2"}`}>
                {m.title}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-2">{chosen.note}</p>
          <code className="block rounded-lg border border-line bg-subtle px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap text-ink">{chosen.command}</code>
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <ShieldCheck size={14} className="shrink-0" />
            <span className="flex-1">{t("Runs only when you click. No sudo. Source: {0}", chosen.source)}</span>
            <button onClick={onTerminal} className="flex items-center gap-1 font-medium text-primary-text">
              <Copy size={13} /> {t("Run in Terminal")}
            </button>
          </div>
        </>
      )}
      {install.error && install.state !== "idle" && <p role="alert" className="text-xs text-bad">{install.error}</p>}
    </div>
  );
}
