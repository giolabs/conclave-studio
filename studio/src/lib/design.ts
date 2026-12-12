// The design phase after a discovery: what it needs from the backend, and sample data for the
// browser preview and the tests.

export type DesignTool = "pencil" | "claude-design" | "prompts";
export type ScreenStatus = "waiting" | "drawing" | "review" | "approved" | "changes";

export interface DesignBrief {
  tool: DesignTool;
  platform: string;
  dark: boolean;
  references: string;
}

export interface Screen {
  name: string;
  /** Repo-relative path of the prompt. */
  prompt: string;
  status: ScreenStatus | string;
  /** A repo-relative PNG (Pencil) or a URL (Claude Design). */
  link: string | null;
}

export interface DesignState {
  system: boolean;
  architecture: boolean;
  screens: Screen[];
  preview: { path: string; text: string } | null;
  open_questions: number;
  finished: boolean;
}

export interface DesignTools {
  pencil_app: boolean;
  pen_cli: boolean;
}

export interface DesignApi {
  tools(): Promise<DesignTools>;
  /** Start the Designer with the PO's brief. */
  start(brief: DesignBrief): Promise<void>;
  state(): Promise<DesignState>;
  /** A PNG the Designer exported, as a data URL. */
  image(path: string): Promise<string>;
  /** The text of a screen's prompt. */
  prompt(path: string): Promise<string>;
  /** Pick the Designer's run up where it stopped. */
  resume(): Promise<void>;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export const tauriDesign: DesignApi = {
  tools: () => call("design_tools"),
  start: (brief) => call("design_start", { brief }),
  state: () => call("design_state"),
  image: (path) => call("design_image", { path }),
  prompt: (path) => call("design_prompt", { path }),
  resume: () => call("design_continue"),
};

/** Whether a link is a web address (Claude Design) rather than a file in the repo (Pencil). */
export const isUrl = (link: string | null) => !!link && /^https:\/\//.test(link);

const KEY = "conclave-studio-design:";

/** Whether a design runs in this repository, kept across reloads until the PO leaves it. */
export const designMark = {
  get: (path: string) => localStorage.getItem(KEY + path) === "on",
  set: (path: string) => localStorage.setItem(KEY + path, "on"),
  clear: (path: string) => localStorage.removeItem(KEY + path),
};

const SCREENS: [string, string][] = [
  ["Book a visit", "book-a-visit"],
  ["Pick a slot", "pick-a-slot"],
  ["Pay deposit", "pay-deposit"],
  ["Clinic agenda", "clinic-agenda"],
  ["Clinic settings", "clinic-settings"],
];

/** A design with the system written and `approved` screens approved, the next one in review. */
export function sampleDesign(approved: number): DesignState {
  const screens = SCREENS.map(([name, slug], i) => ({
    name,
    prompt: `docs/design/prompts/${slug}.md`,
    status: i < approved ? "approved" : i === approved ? "review" : "waiting",
    link: i <= approved ? `design/screens/${slug}.png` : null,
  }));
  return {
    system: true,
    architecture: true,
    screens,
    preview: { path: "docs/design/design-system.md", text: "# Design system: vetbook\n\n## Principles\nCalm screens for busy front desks.\n\n## Color\n- Primary: green 50 to 950\n- [?] Dark surfaces: tinted or neutral\n" },
    open_questions: 1,
    finished: approved >= screens.length,
  };
}

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN8+P9/PQAJYwPpuQ0pAgAAAABJRU5ErkJggg==";

/** The design on sample data. Each call to `state` approves one more screen once started. */
export function sampleDesignApi(): DesignApi {
  let approved = 0;
  let started = false;
  return {
    tools: async () => ({ pencil_app: true, pen_cli: false }),
    start: async () => {
      started = true;
    },
    state: async () => sampleDesign(started ? Math.min(approved++, SCREENS.length) : 0),
    image: async () => PIXEL,
    prompt: async (path) => `# ${path}\n\n## Purpose\nSample prompt.`,
    resume: async () => undefined,
  };
}
