import { Check, Copy, Download, SquareTerminal } from "lucide-react";
import { useState } from "react";
import type { InstallMethod, InstallPlan } from "../../lib/types";
import { Actions, Note, Sheet } from "./Sheet";
import { t } from "../../lib/i18n";
import { Button } from "@/components/ui/button";

/** The PO runs the command in their own terminal: Studio only shows it. */
const MYSELF = "myself";

function Option({ id, title, note, recommended, selected, onSelect }: { id: string; title: string; note: string; recommended?: boolean; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 ${selected ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
      <input type="radio" name="method" value={id} checked={selected} onChange={() => onSelect(id)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-base font-semibold text-ink">
          {title}
          {recommended && <span className="rounded-full bg-surface px-1.5 py-px text-2xs font-medium text-primary-text">{t("Recommended")}</span>}
        </span>
        <span className="text-xs leading-[17px] text-ink-2">{note}</span>
      </span>
    </label>
  );
}

function CommandPreview({ method }: { method: InstallMethod }) {
  const [copied, setCopied] = useState(false);
  // A webview that refuses the clipboard leaves the command on screen to select by hand.
  const copy = () => navigator.clipboard.writeText(method.command).then(() => setCopied(true), () => setCopied(false));
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-subtle px-3.5 py-3">
      <div className="flex items-start gap-2 font-mono text-sm">
        <span className="text-ink-3">$</span>
        <code data-testid="command" className="min-w-0 flex-1 break-all text-ink">{method.command}</code>
        <button onClick={copy} aria-label={t("Copy command")} title={t("Copy command")} className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink">
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      <span className="text-xs text-ink-3">{t("Source: {0}", method.source)}</span>
    </div>
  );
}

interface InstallSheetProps {
  plan: InstallPlan;
  error: string | null;
  onCancel: () => void;
  onTerminal: (method: InstallMethod) => void;
  onRun: (method: InstallMethod) => void;
}

/** Pick how to install or update a tool and see the exact command before anything runs. */
export function InstallSheet({ plan, error, onCancel, onTerminal, onRun }: InstallSheetProps) {
  const [choice, setChoice] = useState(plan.methods[0]?.id ?? MYSELF);
  const method = plan.methods.find((m) => m.id === choice) ?? plan.methods[0];
  const myself = choice === MYSELF;
  return (
    <Sheet icon={Download} title={plan.title} summary={plan.summary} width={580} onDismiss={onCancel}>
      <div role="radiogroup" aria-label={t("How to install")} className="flex flex-col gap-2">
        {plan.methods.map((m) => (
          <Option key={m.id} id={m.id} title={m.title} note={m.note} recommended={m.recommended && plan.methods.length > 1} selected={choice === m.id} onSelect={setChoice} />
        ))}
        <Option id={MYSELF} title={t("I'll do it myself")} note={t("Copy the command and run it in your own terminal.")} selected={myself} onSelect={setChoice} />
      </div>
      {method ? <CommandPreview method={method} /> : <p className="text-xs text-bad">{t("Studio has no way to install this on this Mac.")}</p>}
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
      <Note>{t("Studio never uses sudo, never edits your shell profile and never installs Homebrew for you.")}</Note>
      <Actions>
        <Button variant="outline" size="lg" onClick={onCancel}>
          {myself ? t("Close") : t("Cancel")}
        </Button>
        <span className="flex-1" />
        {method && !myself && (
          <>
            <Button variant="outline" size="lg" onClick={() => onTerminal(method)}>
              <SquareTerminal size={14} />{" "}{t("Open in Terminal")}
            </Button>
            <Button size="lg" onClick={() => onRun(method)}>
              {method.run_label}
            </Button>
          </>
        )}
      </Actions>
    </Sheet>
  );
}
