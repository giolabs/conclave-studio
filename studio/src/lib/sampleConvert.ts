// The conversion on sample data, for tests and for the browser preview (`?convert`).
import type { Checked, ConvertApi, FileDone, Progress, Scan } from "./convert";

export const SAMPLE_SCAN: Scan = {
  found: [
    { format: "scrum", path: "conclave/", counts: [{ label: "ADRs", n: 7 }, { label: "stories", n: 7 }, { label: "sprints", n: 1 }], plan: "convert" },
    { format: "mvp_idea", path: "docs/", counts: [{ label: "product docs", n: 6 }], plan: "context" },
    { format: "agent_rules", path: "CLAUDE.md, AGENTS.md", counts: [{ label: "files", n: 2 }], plan: "keep" },
  ],
  pending: 15,
  grey_zones: 57,
  blocked: null,
  dismissed: false,
  offer: true,
};

const FILES: [string, string, string, number][] = [
  ["conclave/product/adr/ADR-001-monorepo.md", "docs/adr/ADR-0001-monorepo.md", "ADR-0001", 2],
  ["conclave/product/adr/ADR-002-nestjs.md", "docs/adr/ADR-0002-nestjs.md", "ADR-0002", 5],
  ["conclave/sprints/SPRINT-000/stories/FS-001-scaffold.md", "docs/specs/SPEC-0001-scaffold.md", "SPEC-0001", 3],
];

/** `offer` false makes a project with nothing to convert; `fail` makes the run stop with that error. */
export function sampleConvert({ offer = true, fail = null as string | null } = {}): ConvertApi & { calls: string[] } {
  const calls: string[] = [];
  let listener: ((p: Progress) => void) | null = null;
  return {
    calls,
    scan: async () => {
      calls.push("scan");
      return offer ? SAMPLE_SCAN : { ...SAMPLE_SCAN, found: [], pending: 0, offer: false };
    },
    dismiss: async () => {
      calls.push("dismiss");
    },
    run: async (path) => {
      calls.push(`run ${path}`);
      listener?.({ step: "branch", name: "conclave-import-scrum" });
      if (fail) throw new Error(fail);
      FILES.forEach(([from, to, id, grey_zones], i) => {
        const file: FileDone = { step: "file", done: i + 1, total: FILES.length, from, to, id, grey_zones };
        listener?.(file);
      });
      const checked: Checked = { step: "checked", documents: FILES.length, errors: 0, grey_zones: 10 };
      listener?.(checked);
      return checked;
    },
    listen: async (on) => {
      listener = on;
      return () => {
        listener = null;
      };
    },
  };
}
