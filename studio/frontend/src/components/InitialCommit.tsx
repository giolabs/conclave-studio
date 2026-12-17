import { useState } from "react";
import { useApi } from "../lib/api";
import { t } from "../lib/i18n";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

export function InitialCommit({ checkout, techLeadBusy }: { checkout: string; techLeadBusy: boolean }) {
  const api = useApi();
  const [starting, setStarting] = useState(false);
  const [prepareError, setPrepareError] = useState<string>();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<string[]>();
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function prepare() {
    setStarting(true);
    setPrepareError(undefined);
    try {
      await api.prepareGitBase(checkout);
    } catch (failure) {
      setPrepareError(String(failure));
    } finally {
      setStarting(false);
    }
  }

  function review() {
    setSelected([]);
    setFiles(undefined);
    setError(undefined);
    setOpen(true);
    api.initialCommitFiles(checkout).then(setFiles, (failure: unknown) => setError(String(failure)));
  }

  async function commit() {
    setSaving(true);
    setError(undefined);
    try {
      await api.createInitialCommit(checkout, selected, message);
      setOpen(false);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
      {prepareError && <span role="alert" className="text-bad">{prepareError}</span>}
      <Button type="button" variant="outline" size="sm" onClick={review}>{t("Review files for the first commit")}</Button>
      <Button type="button" size="sm" disabled={starting || techLeadBusy} onClick={() => void prepare()}>
        {techLeadBusy ? t("The Tech Lead is working") : t("Prepare Git with Tech Lead")}
      </Button>
    </div>
    <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        <DialogTitle>{t("Create first commit")}</DialogTitle>
        <DialogDescription>{t("Select the files to include in this local commit. The task will stay assigned until you start it.")}</DialogDescription>
        <fieldset disabled={saving} className="grid max-h-[38vh] gap-1 overflow-auto rounded-lg border border-line p-2">
          {files?.map((file) => <label key={file} className="flex items-center gap-2 break-all font-mono text-xs">
            <input type="checkbox" checked={selected.includes(file)} onChange={(event) => {
              const checked = event.target.checked;
              setSelected((current) => checked ? [...current, file] : current.filter((entry) => entry !== file));
            }} />
            {file}
          </label>)}
          {files?.length === 0 && <span>{t("No files are available to commit.")}</span>}
          {!files && !error && <span role="status">{t("Loading files…")}</span>}
        </fieldset>
        <label className="grid gap-1">{t("Commit message")}
          <Input value={message} placeholder={t("Initial project files")} disabled={saving} onChange={(event) => setMessage(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>{t("Cancel")}</Button>
          <Button disabled={saving || selected.length === 0 || !message.trim()} onClick={() => void commit()}>{t("Create first commit")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
