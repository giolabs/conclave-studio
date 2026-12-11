// Documents: every idea, ADR, spec and sprint of the repo, with where it stands.
import { statusName } from "../lib/format";
import { useEffect, useState } from "react";
import { ACCEPTABLE_FROM, useApi } from "../lib/api";
import type { DocRow, Kind } from "../lib/types";
import { SearchField, Toolbar } from "./Toolbar";
import { Pill, Segmented, type Tone } from "./ui";
import { plural, t } from "../lib/i18n";

type Filter = "all" | Kind;

const FILTERS: [Filter, string][] = [
  ["all", t("All")],
  ["idea", t("Ideas")],
  ["adr", t("ADRs")],
  ["spec", t("Specs")],
  ["sprint", t("Sprints")],
];

const DONE = ["accepted", "ready", "done", "active", "closed"];

/** Waiting on the PO's accept reads as needs-po, a final status as ok, the rest as idle. */
export function statusTone(kind: Kind, status: string): Tone {
  if (ACCEPTABLE_FROM[kind] === status) return "needs-po";
  return DONE.includes(status) ? "ok" : "idle";
}

function Row({ doc, onOpen }: { doc: DocRow; onOpen: (id: string) => void }) {
  return (
    <tr onClick={() => onOpen(doc.id)} onKeyDown={(e) => e.key === "Enter" && onOpen(doc.id)} tabIndex={0} className="h-9 cursor-pointer border-b border-line hover:bg-hover">
      <td className="pl-6 font-mono text-[11px] font-semibold text-ink">{doc.id}</td>
      <td className="truncate pr-3 text-[12.5px] font-medium text-ink">{doc.title}</td>
      <td>
        <Pill tone={statusTone(doc.kind, doc.status)}>
          <span className="capitalize">{statusName(doc.status)}</span>
        </Pill>
      </td>
      <td className="font-mono text-[11px] text-ink-2">{doc.version ? `v${doc.version}` : ""}</td>
      <td>{doc.grey_zones > 0 && <Pill tone="needs-po">{plural(doc.grey_zones, "{0} grey zone", "{0} grey zones")}</Pill>}</td>
      <td className="font-mono text-[11px] text-ink-2">{doc.rules > 0 ? plural(doc.rules, "{0} rule", "{0} rules") : ""}</td>
      <td className="truncate pr-6 font-mono text-[10.5px] text-ink-3">{doc.path}</td>
    </tr>
  );
}

export function DocumentsScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const api = useApi();
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.documents().then(setDocs, (e: unknown) => setError(String(e)));
  }, [api]);
  const shown = docs?.filter((d) => filter === "all" || d.kind === filter) ?? [];
  const th = "h-[34px] font-semibold";
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Documents")} breadcrumb={plural(docs?.length ?? 0, "{0} document", "{0} documents")}>
        <Segmented label={t("Kind")} value={filter} onChange={setFilter} options={FILTERS} />
        <SearchField />
      </Toolbar>
      {error && <p role="alert" className="bg-bad-soft px-6 py-1.5 text-xs text-bad">{error}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="sticky top-0 border-b border-line bg-toolbar text-[11px] text-ink-3 backdrop-blur">
            <tr>
              <th className={`${th} w-[132px] pl-6`}>ID</th>
              <th className={th}>{t("Title")}</th>
              <th className={`${th} w-[110px]`}>{t("Status")}</th>
              <th className={`${th} w-[72px]`}>{t("Version")}</th>
              <th className={`${th} w-[116px]`}>{t("Grey zones")}</th>
              <th className={`${th} w-[72px]`}>{t("Rules")}</th>
              <th className={`${th} w-[30%] pr-6`}>{t("File")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((d) => (
              <Row key={d.id} doc={d} onOpen={onOpen} />
            ))}
          </tbody>
        </table>
        {docs && shown.length === 0 && (
          <p className="px-6 py-6 text-xs text-ink-3">
            {t("Nothing here yet. Tell the PM bot your idea, or run")}{" "}<code className="font-mono">conclave new adr "Title"</code>{" "}{t("in the repo.")}
          </p>
        )}
      </div>
    </main>
  );
}
