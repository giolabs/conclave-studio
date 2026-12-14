import { ROLES } from "../lib/format";
import type { Role } from "../lib/types";
import { graphiteEnabled } from "./graphite/TitleBar";

/** Dots follow the .pen: busy bots are a hollow blue ring, everything else is filled. */
function dotStyle(status: string): { background: string; boxShadow: string } {
  const ring = (color: string) => `0 0 0 1.5px ${color}`;
  if (status === "thinking" || status === "working") return { background: "var(--ring)", boxShadow: ring("var(--st-blue)") };
  const fill = status === "blocked" ? "var(--st-red)" : status === "waiting_for_po" ? "var(--st-needs-po)" : "var(--st-idle)";
  return { background: fill, boxShadow: ring("var(--ring)") };
}

export function Avatar({ role, size = 20, status }: { role: Role; size?: number; status?: string }) {
  const info = ROLES[role];
  const graphite = graphiteEnabled();
  const dot = graphite ? Math.max(5, Math.round(size * 0.29)) : Math.max(7, Math.round(size * 0.36));
  return (
    <span className="studio-avatar relative inline-flex shrink-0" data-role={role} style={{ width: size, height: size }} aria-label={info.name}>
      <span
        className="studio-avatar-disc flex h-full w-full items-center justify-center rounded-full font-mono font-semibold"
        style={graphite ? { fontSize: size * 0.37 } : { background: info.color, color: role === "po" ? "var(--on-role-po)" : "#fff", fontSize: size * 0.4 }}
      >
        {info.initials}
      </span>
      {status && (
        <span
          data-testid={`dot-${role}`}
          data-status={status}
          className={`absolute -right-0.5 -bottom-0.5 rounded-full ${status === "thinking" || status === "working" ? "busy-dot" : ""} ${status === "waiting_for_po" ? "needs-po" : ""}`}
          style={{ width: dot, height: dot, ...(graphite ? undefined : dotStyle(status)) }}
        />
      )}
    </span>
  );
}
