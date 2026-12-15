import { invoke } from "../lib/desktop";
import type { DocRow } from "../lib/types";

export type FileStatus = "modified" | "added" | "untracked" | "conflicted";
export interface RepoFile { path: string; status: FileStatus | null }

export type FilePreview =
  | { kind: "missing" | "unsupported" }
  | { kind: "binary"; bytes: number }
  | { kind: "text"; source: string; truncated: boolean; document: Pick<DocRow, "id" | "kind"> | null };

export const explorerData = {
  list: (checkout: string) => invoke<RepoFile[]>("repo_files", { checkout }),
  preview: (checkout: string, path: string) => invoke<FilePreview>("repo_file_preview", { checkout, path }),
  documentPath: (checkout: string, id: string) => invoke<string | null>("repo_document_path", { checkout, id }),
  reveal: (checkout: string, path: string) => invoke<void>("repo_reveal_file", { checkout, path }),
};
