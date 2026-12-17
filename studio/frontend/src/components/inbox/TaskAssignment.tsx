import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { useApi } from "../../lib/api";
import { CODERS, ROLES } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { InboxItem, Role } from "../../lib/types";
import { Avatar } from "../Avatar";
import { BotText, Pill } from "../shared";
import { Button } from "../ui/button";

const roleDetail: Partial<Record<Role, string>> = {
  backend: t("APIs and shared packages"),
  frontend: t("Interfaces and API integration"),
  designer: t("User experience and design system"),
};

export function TaskAssignment({ item, pmRunning, onOpen, onDone }: {
  item: InboxItem;
  onOpen: (id: string) => void;
  onDone: () => void;
  pmRunning: boolean;
}) {
  const api = useApi();
  const [pick, setPick] = useState<Role | null>(null);
  const [asking, setAsking] = useState(false);
  const proposal = item.task?.proposal;
  const role = pick ?? proposal?.role;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const specId = item.task?.spec_id ?? (item.card.id.includes(" · T") ? item.card.id.split(" · T")[0] : undefined);
  async function askPm() {
    if (!specId) return;
    setAsking(true);
    setError(undefined);
    try {
      await api.proposeAssignments(specId);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setAsking(false);
    }
  }
  async function assign() {
    if (!role) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.assignTask(item.card.id, role);
      onDone();
      setBusy(false);
    } catch (failure) {
      setError(String(failure));
      setBusy(false);
    }
  }
  return (
    <section aria-label={t("Assign this task")} className="studio-inbox-detail flex min-w-0 flex-1 flex-col">
      <header className="grid shrink-0 gap-2 border-b border-line px-5 py-4">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-ink-2">{item.card.id}</span>
          <Pill tone="ok">{t("Ready to assign")}</Pill>
          {specId && <Button variant="outline" size="sm" className="ml-auto" onClick={() => onOpen(item.card.id)}>{t("Open SPEC")} <ArrowUpRight size={13} /></Button>}
        </div>
        <h2 className="text-[24px] leading-tight font-semibold">{item.card.title.replaceAll("`", "")}</h2>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">{t("What needs to be done")}</h3>
          <BotText text={item.card.title} className="break-words text-sm text-ink-2" />
          {item.task?.verify && <p className="rounded-lg border border-line bg-subtle px-3 py-2 text-xs">
            <strong className="mr-3">{t("How to verify")}</strong><code className="break-all text-ink-2">{item.task.verify}</code>
          </p>}
        </section>
        {specId && (
          <section aria-label={t("PM recommendation")} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-subtle p-3">
            <div className="grid gap-1">
              <strong className="text-xs">{proposal ? t("PM recommends {0}", ROLES[proposal.role].short) : t("PM recommendation")}</strong>
              <span className="text-xs text-ink-2">{proposal?.reason ?? (pmRunning ? t("The PM is working.") : t("Ask the PM to recommend a bot for each task in this SPEC."))}</span>
            </div>
            <Button variant="outline" size="sm" disabled={asking || pmRunning || busy} onClick={() => void askPm()}>
              {proposal ? t("Ask again") : t("Ask PM for a recommendation")}
            </Button>
          </section>
        )}
        <fieldset disabled={busy} className="min-w-0 border-t border-line pt-2">
          <legend className="pr-2 text-base font-semibold">{t("Who takes it?")}</legend>
          <div className="studio-assignment-options grid gap-2">
            {CODERS.map((bot) => (
              <label key={bot} className="grid cursor-pointer gap-2 rounded-lg border border-line bg-subtle p-3 hover:bg-hover has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Avatar role={bot} size={24} /> {ROLES[bot].short}
                  <input type="radio" name="assignment-bot" aria-label={ROLES[bot].name} className="ml-auto accent-primary" checked={role === bot} onChange={() => setPick(bot)} />
                </span>
                <span className="text-xs text-ink-2">{roleDetail[bot]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-1 rounded-lg border border-line bg-subtle px-3 py-2 text-xs">
          <strong>{specId ? t("After confirming") : t("After assigning")}</strong>
          <p className="text-ink-2">{specId ? t("The task stays assigned until you start implementation from Team Board.") : t("The bot you pick starts on this task in its own worktree and hands it to QA when it is done.")}</p>
        </div>
        {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle px-5 py-3 text-xs">
        <span className="text-ink-2">{role ? t("Selected bot · {0}", ROLES[role].short) : t("Choose a bot to continue.")}</span>
        <Button size="sm" disabled={!role || busy} onClick={() => void assign()}>
          {specId ? t("Confirm assignment") : role ? t("Assign to {0}", ROLES[role].short) : t("Assign task")}
        </Button>
      </footer>
    </section>
  );
}
