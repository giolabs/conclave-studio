import { Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { diffLines, diffSummary } from "../../lib/diff";
import type { RequirementsApi } from "../../lib/requirements";
import type { FileChange, RepairChange } from "../../lib/types";
import { Actions, Note, Sheet } from "./Sheet";
import { plural, t } from "../../lib/i18n";
import { Button } from "@/components/ui/button";

const LINE_TONE = { add: "bg-ok-soft", del: "bg-bad-soft", same: "" };
const LINE_MARK = { add: "+", del: "−", same: " " };

/** The whole file as it will be, with what the repair adds or removes marked. */
function DiffPreview({ file }: { file: FileChange }) {
  const diff = useMemo(() => diffLines(file.before, file.after), [file]);
  return (
    <div data-testid="diff" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-subtle">
      <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{file.path}</span>
        <span className="shrink-0 text-xs text-ok">{diffSummary(file.before, diff)}</span>
      </div>
      <ol className="max-h-64 overflow-auto py-1 font-mono text-xs leading-[17px]">
        {diff.map((line, i) => (
          <li key={i} data-kind={line.kind} className={`flex gap-2 px-3 ${LINE_TONE[line.kind]}`}>
            <span className="w-5 shrink-0 text-right text-ink-3">{i + 1}</span>
            <span className="whitespace-pre text-ink">{`${LINE_MARK[line.kind]} ${line.text}`}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface ItemProps {
  change: RepairChange;
  checked: boolean;
  shown: string | undefined;
  onToggle: () => void;
  onShow: (file: FileChange) => void;
}

function ChangeItem({ change, checked, shown, onToggle, onShow }: ItemProps) {
  return (
    <li className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${checked ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
      <input type="checkbox" aria-label={change.title} checked={checked} onChange={onToggle} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-semibold text-ink">{change.title}</span>
        {change.files.map((file) => (
          <button key={file.path} onClick={() => onShow(file)} aria-pressed={shown === file.path} className={`truncate text-left font-mono text-xs hover:text-ink ${shown === file.path ? "text-primary-text underline" : "text-ink-2"}`}>
            {file.path}
          </button>
        ))}
      </div>
    </li>
  );
}

interface RepairSheetProps {
  api: RequirementsApi;
  repo: string;
  onClose: (applied: boolean) => void;
}

/** The files the repository still needs: tick what to write and read each one first. */
export function RepairSheet({ api, repo, onClose }: RepairSheetProps) {
  const [changes, setChanges] = useState<RepairChange[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [shown, setShown] = useState<FileChange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setError(String(e));
  useEffect(() => {
    api.changes().then((all) => {
      setChanges(all);
      setPicked(all.map((c) => c.id));
      setShown(all[0]?.files[0] ?? null);
    }, fail);
  }, [api]);
  const toggle = (id: string) => setPicked((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  const apply = () => {
    setBusy(true);
    api.apply(picked).then(() => onClose(true), fail).finally(() => setBusy(false));
  };
  const applyLabel = plural(picked.length, "Apply {0} change", "Apply {0} changes");
  return (
    <Sheet icon={Wrench} title={t("Finish setting up {0}", repo)} summary={t("These changes write files in the repo. Review them first: Studio leaves them uncommitted.")} width={720} onDismiss={() => onClose(false)}>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      {changes?.length === 0 && <p className="text-sm text-ink-2">{t("Nothing to write: this repository has every file it needs.")}</p>}
      {changes && changes.length > 0 && (
        <div className="flex gap-3.5">
          <ul aria-label={t("Changes")} className="flex w-[260px] shrink-0 flex-col gap-2">
            {changes.map((change) => (
              <ChangeItem key={change.id} change={change} checked={picked.includes(change.id)} shown={shown?.path} onToggle={() => toggle(change.id)} onShow={setShown} />
            ))}
          </ul>
          {shown && <DiffPreview file={shown} />}
        </div>
      )}
      <Note>{t("Nothing is committed or pushed. You'll see the changes in git status.")}</Note>
      <Actions>
        <Button variant="outline" size="lg" onClick={() => onClose(false)}>
          {t("Cancel")}
        </Button>
        <span className="flex-1" />
        <Button size="lg" onClick={apply} disabled={busy || picked.length === 0}>
          {applyLabel}
        </Button>
      </Actions>
    </Sheet>
  );
}
