import { CircleCheck, CircleDashed, CircleX, FileText, Files, Minus, Plus, Sparkles, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { DiscoveryApi, DocMap, Group, MapCheck, MapFile } from "../../lib/discovery";
import { plural, t } from "../../lib/i18n";
import { Header, Page, Panel, Pill, Primary, ScoreBar, Secondary } from "./parts";

const GROUPS: [Group, string, string][] = [
  ["read", t("Read by Studio"), "bg-ok"],
  ["unread", t("Found, not read yet"), "bg-busy"],
  ["skipped", t("Skipped on purpose"), "bg-ink-3"],
];

function CheckRow({ check }: { check: MapCheck }) {
  const [Icon, color, tone, label] =
    check.state === "done" ? [CircleCheck, "text-ok", "ok", t("Done")] as const
    : check.state === "partial" ? [CircleDashed, "text-busy", "partial", t("Partial")] as const
    : [CircleX, "text-bad", "bad", t("Missing")] as const;
  return (
    <li className="flex items-center gap-3 border-t border-line px-4 py-2.5">
      <Icon size={15} className={`shrink-0 ${color}`} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium">{t(check.label)}</span>
        <span className="truncate text-xs text-ink-3">{t(check.detail)}</span>
      </span>
      <Pill tone={tone}>{label}</Pill>
    </li>
  );
}

function Readiness({ map }: { map: DocMap }) {
  return (
    <section aria-label={t("Readiness")} className="overflow-hidden rounded-[14px] border border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="flex flex-col gap-0.5">
          <span className="text-xl font-bold">{t("{0} of {1}", map.score, map.checks.length)}</span>
          <span className="text-xs text-ink-3">{t("Enough context to plan")}</span>
        </span>
        <ScoreBar states={map.checks.map((c) => c.state)} />
        {map.ready ? <Pill tone="ok" icon={CircleCheck}>{t("Ready to plan")}</Pill> : <Pill tone="po" icon={TriangleAlert}>{t("Not enough to start")}</Pill>}
      </div>
      <ul>{map.checks.map((c) => <CheckRow key={c.key} check={c} />)}</ul>
    </section>
  );
}

function FileRow({ file, used, onUse }: { file: MapFile; used: boolean; onUse?: () => void }) {
  return (
    <li className="flex items-center gap-2 rounded-md px-2 py-1.5">
      <FileText size={14} className="shrink-0 text-ink-3" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono text-xs">{file.path}</span>
        <span className="truncate text-2xs text-ink-3">{t(file.why)}</span>
      </span>
      {onUse && (
        <button onClick={onUse} aria-pressed={used} className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-2xs font-medium ${used ? "border-primary bg-primary-soft text-primary-text" : "border-line-strong text-primary-text"}`}>
          {used ? <CircleCheck size={11} /> : <Plus size={11} />} {used ? t("Used") : t("Use")}
        </button>
      )}
    </li>
  );
}

function FileList({ map, used, toggle }: { map: DocMap; used: string[]; toggle: (path: string) => void }) {
  return (
    <Panel icon={Files} title={t("Every document in the repo")} tag={plural(map.files.length, "{0} markdown file", "{0} markdown files")}>
      <div className="max-h-[520px] overflow-y-auto">
        {GROUPS.map(([group, title, dot]) => {
          const files = map.files.filter((f) => f.group === group);
          if (files.length === 0) return null;
          return (
            <section key={group} aria-label={title} className="border-b border-line px-2 py-2.5">
              <h2 className="flex items-center gap-1.5 px-2 pb-1 text-2xs font-semibold tracking-wide text-ink-2 uppercase">
                <span className={`h-[7px] w-[7px] rounded-full ${dot}`} /> {title}
              </h2>
              <ul>{files.map((f) => <FileRow key={f.path} file={f} used={used.includes(f.path)} onUse={group === "unread" ? () => toggle(f.path) : undefined} />)}</ul>
            </section>
          );
        })}
      </div>
      <div className="flex flex-col gap-2 px-4 py-3">
        <span className="text-2xs font-semibold tracking-wide text-ink-2 uppercase">{t("Layouts checked")}</span>
        <div className="flex flex-wrap gap-1.5">
          {map.layouts.map((l) => <Pill key={l.name} tone={l.found ? "ok" : "idle"} icon={l.found ? CircleCheck : Minus}>{t(l.name)}</Pill>)}
        </div>
      </div>
    </Panel>
  );
}

interface DocMapProps {
  api: DiscoveryApi;
  repo: string;
  /** Start the discovery with the files the PO chose to use as input. */
  onDiscovery: (inputs: string[]) => void;
  /** Go on without a discovery: the setup wizard or the board. */
  onContinue: () => void;
}

/** Every markdown file in the repo with what Studio does with it, and whether there is enough to plan. */
export function DocMapScreen({ api, repo, onDiscovery, onContinue }: DocMapProps) {
  const [map, setMap] = useState<DocMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState<string[]>([]);
  useEffect(() => {
    api.map().then(setMap, (e: unknown) => setError(String(e)));
  }, [api]);
  const toggle = (path: string) => setUsed((u) => (u.includes(path) ? u.filter((p) => p !== path) : [...u, path]));
  return (
    <Page step={0} side={map && <FileList map={map} used={used} toggle={toggle} />}>
      <Header eyebrow={map && !map.ready ? t("{0} has little to plan from", repo) : t("Before you start")} title={t("What Studio found in {0}", repo)}>
        {t("I read every markdown file in the repository, not only the folders conclave knows. Here is what tells the team what the product is, and what is missing.")}
      </Header>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      {map && <Readiness map={map} />}
      {map && !map.ready && (
        <p className="flex items-center gap-2.5 rounded-lg bg-primary-soft px-3 py-2.5 text-xs leading-5 text-primary-text">
          <Sparkles size={15} className="shrink-0" />
          {t("A discovery with the PM fills these in: short rounds of questions and research done for you. You approve each document before the next one starts.")}
        </p>
      )}
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="flex-1" />
        {map && !map.ready ? (
          <>
            <Secondary onClick={onContinue} label={t("Continue without discovery")} />
            <Primary onClick={() => onDiscovery(used)} label={t("Start discovery")} />
          </>
        ) : (
          <>
            {map && <Secondary onClick={() => onDiscovery(used)} label={t("Run a discovery anyway")} />}
            <Primary onClick={onContinue} label={t("Continue")} disabled={!map && !error} />
          </>
        )}
      </div>
    </Page>
  );
}
