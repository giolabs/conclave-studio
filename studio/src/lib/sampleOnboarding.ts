// The first-launch screens on sample data: what a plain browser and the tests run against.
import type { OnboardingApi } from "./onboarding";
import { SAMPLE_BOARD } from "./sample";
import { sampleApi } from "./sampleApi";
import type { OnboardingState, RepoInfo } from "./types";

export const SAMPLE_REPO: RepoInfo = {
  path: "~/code/checkout-api",
  name: "checkout-api",
  is_git: true,
  branch: "main",
  stack: ["TypeScript", "Node"],
  framework: "none",
  initialized: false,
  harness: ["CLAUDE.md"],
};

export const SAMPLE_ONBOARDING: OnboardingState = {
  done: false,
  version: "0.1.1",
  previous: [
    { path: "~/sample/storefront-web", name: "storefront-web", exists: true },
    { path: "~/sample/billing-jobs", name: "billing-jobs", exists: true },
  ],
};

export function sampleOnboarding(repo: RepoInfo = SAMPLE_REPO): OnboardingApi {
  const api = sampleApi();
  let opened = false;
  return {
    runtimes: () => api.setupCheck(),
    fix: (runtime) => api.setupFix(runtime),
    tools: async () => [
      { name: "git", ok: true, detail: "2.47.1 · user.name and user.email set" },
      { name: "gh", ok: false, detail: "Not signed in. Run gh auth login" },
    ],
    pickFolder: async () => repo.path,
    inspect: async () => repo,
    open: async (path) => {
      opened = true;
      return { path, board: SAMPLE_BOARD };
    },
    finish: async (importPrevious) => [...(opened ? [{ path: repo.path, name: repo.name, exists: true }] : []), ...(importPrevious ? SAMPLE_ONBOARDING.previous : [])],
  };
}
