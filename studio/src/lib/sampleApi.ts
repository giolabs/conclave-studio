// An in-memory backend with the design's example ADR, for the browser preview and tests.
import type { Api } from "./api";
import { SAMPLE_BOARD, SAMPLE_NOW } from "./sample";
import type { DocumentView, InboxItem, Question } from "./types";

const QUESTIONS: Question[] = [
  {
    line: 31,
    text: "Where does the user record of truth live?",
    options: [
      { key: "a", text: "Clerk is the source, mirrored to Postgres by webhook", recommended: true },
      { key: "b", text: "Postgres is the source, Clerk only authenticates", recommended: false },
    ],
  },
  {
    line: 34,
    text: "Which session strategy does the API use?",
    options: [
      { key: "a", text: "Short-lived JWT verified at the edge", recommended: true },
      { key: "b", text: "Session lookup on every request", recommended: false },
      { key: "c", text: "Hybrid: JWT plus a revocation list in KV", recommended: false },
    ],
  },
];

const BODY = `# ADR-0005: Auth with Clerk

## Context
- checkout-api needs organizations, invites and SSO for the B2B plan.

## Decision
Adopt Clerk for authentication, organizations and invites.

## Rules
- R-0005-1 MUST verify webhook signatures.

## Verify
\`\`\`bash
! grep -rn "jsonwebtoken" src
\`\`\`
`;

export function sampleApi(): Api & { calls: string[] } {
  const calls: string[] = [];
  let questions = [...QUESTIONS];
  let status = "proposed";
  const card = SAMPLE_BOARD.cards.find((c) => c.id === "ADR-0005")!;
  const item = (): InboxItem => ({ card: { ...card, grey_zones: questions.length }, author: "tech_lead", questions, errors: [], verify: ['! grep -rn "jsonwebtoken" src'], since_ms: SAMPLE_NOW - 4 * 60_000 });
  const doc = (): DocumentView => ({
    id: "ADR-0005",
    kind: "adr",
    path: "docs/adr/ADR-0005-auth-with-clerk.md",
    title: "Auth with Clerk",
    status,
    steps: ["proposed", "accepted", "superseded", "rejected"],
    version: "0.3.0",
    source: `---\nkind: adr\nid: ADR-0005\nstatus: ${status}\n---\n${BODY}`,
    body: BODY,
    questions,
    verify: ['! grep -rn "jsonwebtoken" src'],
    errors: [],
    grey_zones: questions.length,
    versions: [{ commit: "a1b2c3d", date: "2026-12-10", subject: "Propose ADR-0005" }],
  });
  return {
    calls,
    inbox: async () => (status === "proposed" ? [item()] : []),
    document: async () => doc(),
    diff: async () => "--- a/docs/adr/ADR-0005-auth-with-clerk.md\n+++ b/docs/adr/ADR-0005-auth-with-clerk.md\n-- [ ] Where does the user record of truth live?\n+- [x] Where does the user record of truth live? → a) Clerk",
    answer: async (id, line, key, note) => {
      calls.push(`answer ${id} ${line} ${key} ${note ?? ""}`.trim());
      questions = questions.filter((q) => q.line !== line);
    },
    requestChanges: async (id, note) => {
      calls.push(`changes ${id} ${note}`);
    },
    runCheck: async (id) => {
      calls.push(`check ${id}`);
      return [{ id, path: "docs/adr/ADR-0005-auth-with-clerk.md", command: '! grep -rn "jsonwebtoken" src', ok: true, code: 0, stdout: "", stderr: "" }];
    },
    accept: async (id) => {
      calls.push(`accept ${id}`);
      status = "accepted";
      return status;
    },
  };
}
