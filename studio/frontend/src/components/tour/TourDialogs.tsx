import { ArrowRight, BookOpen, Check, ChevronRight, Compass, FileCheck, Inbox, Lightbulb, Plus, Settings2, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { t } from "../../lib/i18n";
import { STOPS } from "../../lib/tour";

const PIPELINE = [t("Idea"), t("ADR"), t("Spec"), t("Tasks"), t("Code"), t("Review")];

function Shell({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} aria-label={label} className="flex w-[540px] flex-col gap-[18px] rounded-[14px] border border-line-strong p-7 shadow-xl ring-0 sm:max-w-none">
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Offered once, after onboarding: start the tour now or later from Help. */
export function TourWelcome({ onStart, onLater }: { onStart: () => void; onLater: () => void }) {
  return (
    <Shell label={t("Take the tour of Conclave Studio")} onClose={onLater}>
      <span className="flex size-10 items-center justify-center rounded-[10px] bg-primary-soft text-primary">
        <Compass size={20} />
      </span>
      <div className="flex flex-col gap-1.5">
        <DialogTitle className="text-xl font-semibold text-ink">{t("Take the tour of Conclave Studio")}</DialogTitle>
        <DialogDescription className="text-sm leading-relaxed text-ink-2">
          {t("Three minutes, {0} stops on the real app. You'll see how one idea becomes an ADR, a spec, tasks, code and a review, and where you decide at each step.", STOPS.length)}
        </DialogDescription>
      </div>
      <ol className="flex flex-wrap items-center gap-1.5" aria-label={t("The pipeline")}>
        {PIPELINE.map((stage, i) => (
          <li key={stage} className="flex items-center gap-1.5">
            <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-xs font-medium text-ink">{stage}</span>
            {i < PIPELINE.length - 1 && <ChevronRight size={12} className="text-ink-3" />}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="flex-1 text-xs text-ink-3">{t("Replay it any time from Help")}</span>
        <Button variant="outline" onClick={onLater}>
          {t("Not now")}
        </Button>
        <Button onClick={onStart} autoFocus>
          {t("Start the tour")}
          <ArrowRight />
        </Button>
      </div>
    </Shell>
  );
}

const LOOP: [ReactNode, string][] = [
  [<Lightbulb size={16} />, t("Drop an idea with New idea")],
  [<Inbox size={16} />, t("Clear the Decision inbox: accept, answer, approve")],
  [<Workflow size={16} />, t("Follow the handoffs live in Handoff flow")],
  [<FileCheck size={16} />, t("Review specs and code before you accept")],
  [<Settings2 size={16} />, t("Tune models and effort in Team settings")],
];

/** The end of the tour: the PO's daily loop, the guide and a first idea. */
export function TourDone({ onGuide, onIdea, onClose }: { onGuide: () => void; onIdea: () => void; onClose: () => void }) {
  return (
    <Shell label={t("You're ready to run your team")} onClose={onClose}>
      <span className="flex size-10 items-center justify-center rounded-full bg-ok-soft text-ok">
        <Check size={20} />
      </span>
      <div className="flex flex-col gap-1.5">
        <DialogTitle className="text-xl font-semibold text-ink">{t("You're ready to run your team")}</DialogTitle>
        <DialogDescription className="text-sm text-ink-2">{t("Your daily loop as the product owner:")}</DialogDescription>
      </div>
      <ul className="flex flex-col gap-2.5">
        {LOOP.map(([icon, text]) => (
          <li key={text} className="flex items-center gap-2.5 text-[13px] text-ink">
            <span className="text-primary">{icon}</span>
            {text}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2.5 pt-1.5">
        <span className="flex-1 text-xs text-ink-3">{t("Replay from Help → Take the tour")}</span>
        <Button variant="outline" onClick={onGuide}>
          <BookOpen />
          {t("Instruction manual")}
        </Button>
        <Button onClick={onIdea} autoFocus>
          <Plus />
          {t("New idea")}
        </Button>
      </div>
    </Shell>
  );
}
