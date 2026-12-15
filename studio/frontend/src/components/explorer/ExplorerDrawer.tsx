import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ArrowUpRight, Braces, ChevronDown, ChevronRight, Copy, File, FileText, Filter, Folder, FolderOpen, LockKeyhole, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { explorerData, type FilePreview, type FileStatus, type RepoFile } from "../../data/explorer";
import { t } from "../../lib/i18n";
import { Resizer, usePanel, useWindowWidth } from "../../lib/resize";
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from "../ui/dialog";

type Node = {
  path: string;
  parent: string;
  name: string;
  status: FileStatus | null;
  folder: boolean;
};
type Row = Node & { depth: number };

function tree(files: RepoFile[]) {
  const indexed = new Map<string, Node>();
  for (const file of files) {
    const parts = file.path.split("/");
    let parent = "";
    for (const [index, name] of parts.entries()) {
      const path = parent ? `${parent}/${name}` : name;
      const folder = index < parts.length - 1;
      if (!indexed.has(path)) indexed.set(path, { path, parent, name, folder, status: folder ? null : file.status });
      parent = path;
    }
  }
  const children = new Map<string, Node[]>();
  for (const node of indexed.values()) {
    const siblings = children.get(node.parent) ?? [];
    siblings.push(node);
    children.set(node.parent, siblings);
  }
  for (const nodes of children.values()) {
    nodes.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }
  return children;
}

function filterPath(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function parents(path: string) {
  const parts = path.split("/");
  return parts.map((_, index) => parts.slice(0, index).join("/"));
}

function suffix(path: string) {
  return path.split("/").at(-1)?.split(".").at(-1)?.toLowerCase() ?? "";
}

const LANGUAGES: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", rs: "Rust",
  py: "Python", md: "Markdown", json: "JSON", toml: "TOML", yaml: "YAML", yml: "YAML",
  css: "CSS", html: "HTML", sh: "Shell", sql: "SQL", go: "Go", swift: "Swift",
};

const statuses = {
  modified: ["M", "Modified"], added: ["A", "Added"],
  untracked: ["?", "Untracked"], conflicted: ["!", "Conflicted"],
} as const;

function ItemIcon({ row, expanded }: { row: Row; expanded: boolean }) {
  if (row.folder) return expanded ? <FolderOpen size={15} /> : <Folder size={15} />;
  if (suffix(row.path) === "md") return <FileText size={14} />;
  return LANGUAGES[suffix(row.path)] ? <Braces size={14} /> : <File size={14} />;
}

interface Props {
  repo: string;
  checkout: string;
  startDocument?: string;
  onClose: () => void;
  onOpen: (id: string) => void;
}

export function ExplorerDrawer({ repo, checkout, startDocument, onClose, onOpen }: Props) {
  const compact = useWindowWidth() < 1100;
  const panel = usePanel("file-explorer", 400, 340, 530);
  const [files, setFiles] = useState<RepoFile[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [failure, setFailure] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(() => new Set(["", "docs"]));
  const [selection, setSelection] = useState("");
  const [focused, setFocused] = useState("");
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [notice, setNotice] = useState("");
  const filter = useRef<HTMLInputElement>(null);
  const items = useRef(new Map<string, HTMLElement>());
  const requested = useRef(false);

  useEffect(() => {
    let active = true;
    void explorerData.list(checkout).then(
      (next) => { if (active) { setFiles(next); setFailure(""); } },
      () => { if (active) { setFiles(null); setFailure(t("Could not read the repository files.")); } },
    );
    return () => { active = false; };
  }, [checkout, revision]);

  useEffect(() => {
    let active = true;
    if (startDocument && !requested.current) {
      void explorerData.documentPath(checkout, startDocument).then((path) => {
        if (!active) return;
        requested.current = true;
        if (!path) { setNotice(t("The card’s document is no longer available.")); return; }
        setSelection(path);
        setFocused(path);
        setExpanded(new Set(parents(path)));
      }).catch(() => { if (active) setNotice(t("Could not locate the card’s document.")); });
    }
    return () => { active = false; };
  }, [checkout, startDocument]);

  useEffect(() => {
    if (!selection) return;
    let active = true;
    void explorerData.preview(checkout, selection).then(
      (next) => { if (active) setPreview(next); },
      () => { if (active) setPreview({ kind: "unsupported" }); },
    );
    return () => { active = false; };
  }, [checkout, selection, revision]);

  useEffect(() => { filter.current?.focus(); }, [compact]);
  useEffect(() => {
    if (startDocument && selection && files) items.current.get(selection)?.scrollIntoView({ block: "nearest" });
  }, [files, selection, startDocument]);

  const search = filterPath(query.trim());
  const filtered = useMemo(() => files?.filter((file) => !search || filterPath(file.path).includes(search)) ?? [], [files, search]);
  const children = useMemo(() => tree(filtered), [filtered]);
  const isOpen = (path: string) => search ? true : expanded.has(path);
  const rows: Row[] = [];
  function show(parent: string, depth: number) {
    for (const node of children.get(parent) ?? []) {
      rows.push({ ...node, depth });
      if (node.folder && isOpen(node.path)) show(node.path, depth + 1);
    }
  }
  if (files && filtered.length) {
    rows.push({ path: "", name: repo, parent: "", folder: true, status: null, depth: 1 });
    if (isOpen("")) show("", 2);
  }
  const active = rows.some((row) => row.path === focused) ? focused : rows[0]?.path;
  const select = (row: Row) => {
    if (row.folder) {
      if (search) return;
      setExpanded((old) => {
        const next = new Set(old);
        if (next.has(row.path)) next.delete(row.path);
        else next.add(row.path);
        return next;
      });
    } else if (selection !== row.path) {
      setPreview(null);
      setSelection(row.path);
      setNotice("");
    }
  };

  function move(row: Row, key: KeyboardEvent<HTMLElement>) {
    const index = rows.indexOf(row);
    let target: Row | undefined;
    switch (key.key) {
      case "ArrowDown": target = rows[index + 1]; break;
      case "ArrowUp": target = rows[index - 1]; break;
      case "Home": target = rows[0]; break;
      case "End": target = rows.at(-1); break;
      case "ArrowRight":
        if (row.folder && !isOpen(row.path)) select(row);
        else if (row.folder && rows[index + 1]?.parent === row.path) target = rows[index + 1];
        break;
      case "ArrowLeft":
        if (row.folder && isOpen(row.path) && !search) select(row);
        else if (row.path) target = rows.find((item) => item.path === row.parent);
        break;
      case "Enter": {
        const document = selection === row.path && preview?.kind === "text" ? preview.document : null;
        if (!row.folder && document) onOpen(document.id);
        else select(row);
        break;
      }
      case " ": select(row); break;
      default: return;
    }
    key.preventDefault();
    if (target) items.current.get(target.path)?.focus();
  }

  const refresh = () => { setPreview(null); setRevision((value) => value + 1); };
  const document = preview?.kind === "text" ? preview.document : null;
  const currentFile = preview && (preview.kind === "text" || preview.kind === "binary");
  const copyPath = () => {
    void navigator.clipboard.writeText(selection).then(
      () => setNotice(t("Copied to clipboard.")),
      () => setNotice(t("Could not copy the relative path.")),
    );
  };
  const reveal = () => {
    void explorerData.reveal(checkout, selection).catch(() => setNotice(t("Could not show the file in Finder.")));
  };

  const contents = (
    <>
      <header className="studio-explorer-header">
        <Folder size={16} aria-hidden />
        {compact ? <DialogTitle>{t("Files")}</DialogTitle> : <h2 id="studio-explorer-title">{t("Files")}</h2>}
        <code title={repo}>{repo}</code>
        <button type="button" onClick={refresh} aria-label={t("Refresh files")} title={t("Refresh files")}><RefreshCw size={14} /></button>
        <button type="button" onClick={onClose} aria-label={t("Close file explorer")} title={t("Close file explorer")}><X size={16} /></button>
      </header>
      <div className="studio-explorer-filter">
        <Filter size={14} aria-hidden />
        <input ref={filter} aria-label={t("Filter files")} placeholder={t("Filter files")} onKeyDown={(event) => {
          if (event.key === "ArrowDown" && active !== undefined) {
            event.preventDefault();
            items.current.get(active)?.focus();
          }
        }} value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && <button type="button" aria-label={t("Clear filter")} title={t("Clear filter")} onClick={() => { setQuery(""); filter.current?.focus(); }}><X size={13} /></button>}
      </div>
      <div className="studio-explorer-scroll">
        {failure ? <p role="alert" className="studio-explorer-message">{failure}</p> : files === null ? (
          <p role="status" className="studio-explorer-message">{t("Reading repository files…")}</p>
        ) : rows.length === 0 ? (
          <div className="studio-explorer-message">
            <p>{search ? t("No files match “{0}”.", query.trim()) : t("No files are visible in this repository.")}</p>
            {query && <button type="button" className="studio-support-button" onClick={() => { setQuery(""); filter.current?.focus(); }}>{t("Clear filter")}</button>}
          </div>
        ) : (
          <div role="tree" aria-label={t("Repository files")}>
            {rows.map((row) => {
              const status = row.status ? statuses[row.status] : null;
              const open = row.folder && isOpen(row.path);
              return (
                <div key={row.path} role="treeitem" aria-level={row.depth} aria-expanded={row.folder ? open : undefined}
                  aria-selected={!row.folder && selection === row.path} tabIndex={row.path === active ? 0 : -1}
                  ref={(element) => { if (element) items.current.set(row.path, element); else items.current.delete(row.path); }}
                  onFocus={() => setFocused(row.path)} onKeyDown={(event) => move(row, event)}
                  onClick={(event) => { event.currentTarget.focus(); select(row); }}
                  className="studio-explorer-item" style={{ paddingInlineStart: 6 + (row.depth - 1) * 14 }} title={row.path || repo}>
                  <span className="studio-explorer-chevron" aria-hidden>{row.folder && (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}</span>
                  <span aria-hidden><ItemIcon row={row} expanded={open} /></span>
                  <span className="studio-explorer-name">{row.name}</span>
                  {status && <span className="studio-explorer-status" data-status={row.status}>{status[0]} {t(status[1])}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {selection && (
        <section className="studio-explorer-detail" aria-label={t("Selected file")}>
          <div className="studio-explorer-detail-label">
            <strong>{document ? t("Selected") : selection.split("/").at(-1)}</strong>
            {document && <><code>{document.id}</code><span className="studio-explorer-recognized">{t("Recognized {0}", document.kind.toUpperCase())}</span></>}
            {preview?.kind === "text" && !document && <><span>{LANGUAGES[suffix(selection)] ?? t("Text")}</span><span><LockKeyhole size={11} />{t("Read only")}</span></>}
          </div>
          <code className="studio-explorer-path" title={selection}>{selection}</code>
          {!preview && <p role="status">{t("Loading…")}</p>}
          {preview?.kind === "missing" && <p role="status">{t("The selected file is no longer available.")}</p>}
          {preview?.kind === "unsupported" && <p role="status">{t("A preview is unavailable for this file.")}</p>}
          {preview?.kind === "binary" && <p>{t("Binary file · {0} bytes", new Intl.NumberFormat().format(preview.bytes))}</p>}
          {preview?.kind === "text" && !document && (
            <div className="studio-explorer-preview">
              <pre aria-label={t("Read-only file preview")} tabIndex={0}><code>{preview.source.split("\n").map((line, index) => (
                <span key={index}><span aria-hidden>{index + 1}</span>{line}{"\n"}</span>
              ))}</code></pre>
              {preview.truncated && <p>{t("Showing the beginning of the file.")}</p>}
            </div>
          )}
          {document && <button type="button" className="studio-explorer-open" onClick={() => onOpen(document.id)}>{t("Open document")} <ArrowUpRight size={14} /></button>}
          {currentFile && <div className="studio-explorer-file-actions">
            <button type="button" onClick={copyPath}><Copy size={13} />{t("Copy relative path")}</button>
            <button type="button" onClick={reveal}><FolderOpen size={14} />{t("Show in Finder")}</button>
          </div>}
        </section>
      )}
      {notice && <p className="studio-explorer-notice" role="status">{notice}</p>}
      <footer className="studio-explorer-keys">
        <span><kbd>↑↓</kbd> {t("move")}</span>
        <span><kbd>←→</kbd> {t("expand or collapse")}</span>
        <span><kbd>Enter</kbd> {t("open")}</span>
        <span><kbd>Esc</kbd> {t("close")}</span>
      </footer>
    </>
  );
  return compact ? (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup className="studio-explorer-panel studio-explorer-overlay" initialFocus={filter} finalFocus={false}>
          {contents}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  ) : (
    <aside className="studio-explorer-panel" aria-labelledby="studio-explorer-title" style={{ width: panel.width }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
      <Resizer panel={panel} edge="left" label={t("Resize file explorer")} />
      {contents}
    </aside>
  );
}
