import { ROLES } from "../lib/format";
import type { Role } from "../lib/types";

const DOT: Record<string, string> = {
  thinking: "var(--st-blue)",
  working: "var(--st-blue)",
  paused: "var(--st-idle)",
  blocked: "var(--st-red)",
  waiting_for_po: "var(--st-needs-po)",
  idle: "var(--st-idle)",
};

export function Avatar({ role, size = 20, status }: { role: Role; size?: number; status?: string }) {
  const info = ROLES[role];
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-label={info.name}>
      <span
        className="flex h-full w-full items-center justify-center rounded-full font-mono font-semibold"
        style={{ background: info.color, color: role === "po" ? "var(--on-role-po)" : "#fff", fontSize: size * 0.4 }}
      >
        {info.initials}
      </span>
      {status && (
        <span
          data-testid={`dot-${role}`}
          className={`absolute -right-0.5 -bottom-0.5 h-[7px] w-[7px] rounded-full ring-[1.5px] ring-ring ${status === "thinking" || status === "working" ? "busy-dot" : ""}`}
          style={{ background: DOT[status] }}
        />
      )}
    </span>
  );
}
