import { FolderGit2 } from "lucide-react";

export function OpenRepo({ onOpen, error }: { onOpen: () => void; error: string | null }) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-4" data-tauri-drag-region>
      <FolderGit2 size={28} className="text-ink-3" />
      <h1 className="text-lg font-semibold">Open a repository</h1>
      <p className="max-w-sm text-center text-[13px] text-ink-2">Pick a repo set up with conclave. Studio reads its ideas, ADRs and specs, and keeps the board in sync with the files.</p>
      <button onClick={onOpen} className="h-8 rounded-[9px] bg-accent px-4 text-[13px] font-semibold text-on-accent">
        Choose folder…
      </button>
      {error && (
        <p role="alert" className="max-w-md text-center text-xs text-bad">
          {error}
        </p>
      )}
    </main>
  );
}
