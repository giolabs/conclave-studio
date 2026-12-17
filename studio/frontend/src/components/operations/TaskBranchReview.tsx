import { FileCode, FolderOpen, GitBranch, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "../../lib/desktop";
import { t } from "../../lib/i18n";
import type { Role } from "../../lib/types";

interface ChangedFile {
  path: string;
  previous_path: string | null;
  status: string;
}

interface Review {
  branch: string;
  base: string;
  head: string;
  recorded_base: boolean;
  files: ChangedFile[];
}

const STATUS: Record<string, string> = {
  A: "Added", M: "Modified", D: "Deleted", R: "Renamed", C: "Copied", T: "Type changed",
};

function tone(line: string) {
  if (line.startsWith("diff ") || line.startsWith("+++") || line.startsWith("---")) return "text-ink-2 font-semibold";
  if (line.startsWith("+")) return "bg-ok-soft text-ok";
  if (line.startsWith("-")) return "bg-bad-soft text-bad";
  if (line.startsWith("@@")) return "bg-primary-soft text-primary-text";
  return "text-ink";
}

export function TaskBranchReview({ role, task }: { role: Role; task: string }) {
  const [revision, setRevision] = useState(0);
  const [review, setReview] = useState<Review>();
  const [selected, setSelected] = useState<string>();
  const [patch, setPatch] = useState<string>();
  const [reviewError, setReviewError] = useState<string>();
  const [patchError, setPatchError] = useState<string>();
  useEffect(() => {
    let live = true;
    void invoke<Review>("task_branch_review", { role, task }).then((next) => {
      if (!live) return;
      setReview(next);
      setSelected((previous) => next.files.some((file) => file.path === previous) ? previous : next.files[0]?.path);
    }, (error: unknown) => { if (live) setReviewError(String(error)); });
    return () => { live = false; };
  }, [revision, role, task]);
  const head = review?.head;
  useEffect(() => {
    if (!head || !selected) return;
    let live = true;
    void invoke<string>("task_branch_diff", { role, task, head, path: selected }).then(
      (next) => { if (live) setPatch(next); },
      (error: unknown) => { if (live) setPatchError(String(error)); },
    );
    return () => { live = false; };
  }, [head, revision, role, selected, task]);

  const groups = new Map<string, ChangedFile[]>();
  for (const file of review?.files ?? []) {
    const folder = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : ".";
    const group = groups.get(folder) ?? [];
    group.push(file);
    groups.set(folder, group);
  }
  const file = review?.files.find((item) => item.path === selected);

  return <section className="ops-feed flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface"
    aria-label={t("Branch changes")}>
    <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 text-xs">
      {review && <>
        <GitBranch size={15} aria-hidden />
        <strong className="break-all">{review.branch}</strong>
        <code className="text-ink-2">{review.base.slice(0, 8)} → {review.head.slice(0, 8)}</code>
      </>}
      <button type="button" className="ops-button ml-auto" onClick={() => {
        setReviewError(undefined);
        setReview(undefined);
        setPatch(undefined);
        setPatchError(undefined);
        setRevision((previous) => previous + 1);
      }}><RefreshCw size={13} />{t("Refresh diff")}</button>
    </header>
    {!review && !reviewError && <p role="status" className="p-4 text-xs text-ink-2">{t("Loading diff…")}</p>}
    {reviewError && <p role="alert" className="p-4 text-xs text-bad">{reviewError}</p>}
    {review && !review.recorded_base && <p className="border-b border-line px-4 py-2 text-xs text-ink-2">{t("This older task uses the shared ancestor with the current checkout as its base.")}</p>}
    {review && !review.files.length && <p className="p-4 text-xs text-ink-2">{t("This branch has no committed changes.")}</p>}
    {file && <div className="flex min-h-0 flex-1">
      <nav className="w-1/3 max-w-72 shrink-0 overflow-y-auto border-r border-line p-2 text-xs" aria-label={t("Changed files")}>
        {[...groups].map(([folder, files]) => <details key={folder} open className="mb-2">
          <summary className="cursor-pointer break-all px-2 py-1.5 text-ink-2">
            <FolderOpen size={13} className="mr-1.5 inline" aria-hidden />{folder === "." ? t("Repository root") : folder}
          </summary>
          {files.map((item) => <button key={item.path} className="flex w-full items-start gap-2 rounded-md py-1.5 pr-2 pl-5 text-left hover:bg-hover aria-pressed:bg-primary-soft"
            type="button" aria-pressed={item.path === selected} onClick={() => {
              if (item.path === selected) return;
              setPatch(undefined);
              setPatchError(undefined);
              setSelected(item.path);
            }}>
            <FileCode size={13} className="shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 break-all">{item.path.split("/").at(-1)}</span>
            <span className="shrink-0 text-ink-2">{t(STATUS[item.status[0]] ?? item.status)}</span>
          </button>)}
        </details>)}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <h2 className="break-all border-b border-line px-3 py-2 font-mono text-xs">{file.previous_path && `${file.previous_path} → `}{file.path}</h2>
        {patchError && <p role="alert" className="p-3 text-xs text-bad">{patchError}</p>}
        {patch === undefined && !patchError && <p role="status" className="p-3 text-xs text-ink-2">{t("Loading diff…")}</p>}
        {patch !== undefined && <pre tabIndex={0} className="min-h-0 flex-1 overflow-auto py-2 font-mono text-xs leading-5" aria-label={t("File diff")}>
          {patch.replace(/\n$/, "").split("\n").map((line, index) =>
            <span key={index} className={`block min-w-max px-3 ${tone(line)}`}>{line || " "}</span>)}
        </pre>}
      </div>
    </div>}
  </section>;
}
