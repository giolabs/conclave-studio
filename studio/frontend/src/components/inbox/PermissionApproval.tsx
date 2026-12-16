import { useState } from "react";
import { useApi } from "../../lib/api";
import type { BotLive, ToolApproval } from "../../lib/bots";
import { ROLES } from "../../lib/format";
import { t } from "../../lib/i18n";
import { pendingPermission, type PermissionRequest } from "../../lib/permissions";
import type { Role } from "../../lib/types";
import { PermissionDetails } from "../PermissionDetails";
import { Button } from "../ui/button";

export function PermissionLink({ role, live, onPermission }: {
  role: Role; live?: BotLive; onPermission?: (request: PermissionRequest) => void;
}) {
  const request = pendingPermission(role, live);
  if (!request || !onPermission) return null;
  return <div><Button variant="outline" size="sm" onClick={() => onPermission(request)}>{t("Review a permission")}</Button></div>;
}

export function PermissionApproval({ request, approval, onApproved }: {
  request: PermissionRequest; approval: ToolApproval; onApproved?: (request: PermissionRequest) => void;
}) {
  const api = useApi();
  const [answering, setAnswering] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [error, setError] = useState<string>();
  async function answer(allowed: boolean) {
    setAnswering(true);
    setError(undefined);
    try {
      await api.approve(request.role, request.id, allowed);
      setAnswered(true);
      if (allowed) onApproved?.(request);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setAnswering(false);
    }
  }

  if (answered) return null;
  return <div className="needs-po grid min-w-0 gap-3 rounded-xl border border-needs-po bg-needs-po-soft p-4 text-sm" data-request-id={request.id}>
    <p>{ROLES[request.role].name} {t("asks to")} <strong>{approval.action}</strong></p>
    <PermissionDetails approval={approval} />
    {error && <p role="alert" className="text-xs text-bad">{t(error)}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" size="sm" disabled={answering} onClick={() => void answer(false)}>{t("Decline")}</Button>
      <Button size="sm" disabled={answering} onClick={() => void answer(true)}>{t("Approve")}</Button>
    </div>
  </div>;
}
