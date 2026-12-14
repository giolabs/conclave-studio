import { invoke } from "../lib/desktop";

export interface Epic {
  id: string;
  title: string;
  body: string;
}

export interface PlannedSprint {
  number: number;
  theme: string;
  epics: string[];
}

export interface ProductPlan {
  path: string;
  method: string;
  epics: Epic[];
  sprints: PlannedSprint[];
  after_launch: string;
}

export interface RoadmapData {
  read(): Promise<ProductPlan | null>;
}

export const desktopRoadmap: RoadmapData = { read: () => invoke("roadmap_plan") };

export const sampleRoadmap: RoadmapData = {
  async read() {
    return {
      path: "docs/product/scrum.md",
      method: "One week per sprint.",
      epics: [
        { id: "EP-1", title: "Account setup", body: "Create a workspace and invite its first member." },
        { id: "EP-2", title: "Project review", body: "Bring decisions into the team workspace." },
      ],
      sprints: [
        { number: 1, theme: "Organizations and invites", epics: ["EP-1"] },
        { number: 2, theme: "Team decisions", epics: ["EP-2"] },
      ],
      after_launch: "Workspace templates.",
    };
  },
};
