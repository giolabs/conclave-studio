import type { ToolApproval } from "../lib/bots";
import { t } from "../lib/i18n";

export function PermissionDetails({ approval }: { approval: ToolApproval }) {
  const action = approval.details;
  const value = action.kind === "command" ? action.command
    : action.kind === "edit_file" || action.kind === "read_file" ? action.path
    : action.kind === "search" ? action.query : action.name;
  return (
    <div className="grid min-w-0 gap-1.5">
      {value.trim()
        ? <pre aria-label={t("Requested operation")} className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-surface p-2 font-mono text-xs text-ink">{value}</pre>
        : <p className="text-xs text-ink-2">{t("The agent did not provide operation details.")}</p>}
      {approval.reason && <p className="break-words text-xs text-ink-2"><strong>{t("Agent’s reason")}</strong>{" · "}{approval.reason}</p>}
    </div>
  );
}
