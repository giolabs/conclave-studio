// A line diff for the repair preview. The files are small (a bot definition, a .gitignore),
// so the plain longest-common-subsequence table is enough.

export interface DiffLine {
  kind: "add" | "del" | "same";
  text: string;
}

function lines(text: string): string[] {
  const all = text.split("\n");
  return all[all.length - 1] === "" ? all.slice(0, -1) : all;
}

/** `before` → `after`, line by line. A null `before` is a new file: every line is added. */
export function diffLines(before: string | null, after: string): DiffLine[] {
  const a = before === null ? [] : lines(before);
  const b = lines(after);
  // lcs[i][j]: length of the longest common subsequence of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push({ kind: "same", text: a[i++] }), j++;
    else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) out.push({ kind: "del", text: a[i++] });
    else out.push({ kind: "add", text: b[j++] });
  }
  return out;
}

/** "new · +11" for a new file, "+2 −1" for an edit. */
export function diffSummary(before: string | null, diff: DiffLine[]): string {
  const added = diff.filter((l) => l.kind === "add").length;
  const removed = diff.filter((l) => l.kind === "del").length;
  if (before === null) return `new · +${added}`;
  return removed ? `+${added} −${removed}` : `+${added}`;
}
