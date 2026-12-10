import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import Markdown from "react-markdown";
import { ACCEPTABLE_FROM, useApi } from "../lib/api";
import type { DocumentView } from "../lib/types";
import { DecisionBar, VerifyPanel } from "./Decide";

type Mode = "rendered" | "source" | "diff";

function Steps({ doc }: { doc: DocumentView }) {
  return (
    <ol aria-label="Status" className="flex items-center gap-1.5 text-[11px]">
      {doc.steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5 capitalize">
          {i > 0 && <ChevronRight size={11} className="text-ink-3" />}
          {s === doc.status ? <span className="rounded bg-needs-po-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-needs-po">{s}</span> : <span className="text-ink-3">{s}</span>}
        </li>
      ))}
    </ol>
  );
}

function Segments({ mode, setMode, diffLabel }: { mode: Mode; setMode: (m: Mode) => void; diffLabel: string | null }) {
  const options: [Mode, string][] = [["rendered", "Rendered"], ["source", "Source"]];
  if (diffLabel) options.push(["diff", diffLabel]);
  return (
    <div role="tablist" className="flex rounded-[10px] bg-hover p-0.5">
      {options.map(([m, label]) => (
        <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`h-6 rounded-[7px] px-2.5 text-xs ${mode === m ? "bg-surface font-semibold text-ink" : "text-ink-2"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Diff({ text }: { text: string }) {
  if (!text.trim()) return <p className="text-xs text-ink-3">No changes since that version.</p>;
  return (
    <pre className="overflow-x-auto rounded-xl bg-subtle p-3 font-mono text-[11.5px] leading-5">
      {text.split("\n").map((l, i) => (
        <div key={i} className={l.startsWith("+") && !l.startsWith("+++") ? "text-ok" : l.startsWith("-") && !l.startsWith("---") ? "text-bad" : "text-ink-2"}>
          {l || " "}
        </div>
      ))}
    </pre>
  );
}

function Body({ doc, mode, diff }: { doc: DocumentView; mode: Mode; diff: string | null }) {
  if (mode === "source") return <pre className="font-mono text-[12px] leading-5 whitespace-pre-wrap text-ink">{doc.source}</pre>;
  if (mode === "diff") return diff === null ? <p className="text-xs text-ink-3">Loading diff…</p> : <Diff text={diff} />;
  // react-markdown renders no raw HTML, so a document can't inject script into the webview.
  return (
    <div className="prose-doc">
      <Markdown>{doc.body}</Markdown>
    </div>
  );
}

export function DocumentScreen({ id }: { id: string }) {
  const api = useApi();
  const [doc, setDoc] = useState<DocumentView | null>(null);
  const [mode, setMode] = useState<Mode>("rendered");
  const [diff, setDiff] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.document(id).then(setDoc, (e: unknown) => setError(String(e)));
  }, [api, id]);
  useEffect(load, [load]);
  const base = doc?.versions[0];
  useEffect(() => {
    if (mode !== "diff" || !doc || !base) return;
    setDiff(null);
    api.diff(doc.path, base.commit).then(setDiff, (e: unknown) => setError(String(e)));
  }, [api, mode, doc, base]);

  if (error) return <p role="alert" className="p-6 text-xs text-bad">{error}</p>;
  if (!doc) return null;
  const acceptable = ACCEPTABLE_FROM[doc.kind] === doc.status;
  const blockedBy = doc.errors[0] ?? (doc.grey_zones > 0 ? `${doc.grey_zones} grey zone(s) left: answer them in the Decision inbox first.` : null);
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-toolbar px-6" data-tauri-drag-region>
        <h1 className="text-sm font-semibold">{doc.id}</h1>
        <span className="font-mono text-[11px] text-ink-3">{doc.path}</span>
        <span className="flex-1" data-tauri-drag-region />
        <Segments mode={mode} setMode={setMode} diffLabel={base ? `Diff vs ${base.commit}` : null} />
      </header>
      <div className="flex h-11 items-center gap-3.5 px-6 text-xs">
        <Steps doc={doc} />
        {doc.version && <span className="font-mono text-[11px] font-semibold">v{doc.version}</span>}
        {base && <span className="text-ink-3">Last commit {base.date}</span>}
      </div>
      <div className="flex min-h-0 flex-1 gap-8 overflow-y-auto px-6 py-5">
        <article className="max-w-[720px] flex-1">
          <Body doc={doc} mode={mode} diff={diff} />
        </article>
        <aside className="w-[220px] shrink-0">
          <VerifyPanel id={doc.id} commands={doc.verify} />
        </aside>
      </div>
      {acceptable && <DecisionBar id={doc.id} canAccept={blockedBy === null} blockedBy={blockedBy} pending={0} onDone={load} />}
    </main>
  );
}
