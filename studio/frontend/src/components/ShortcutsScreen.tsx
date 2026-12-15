import { ArrowLeft, Search, SearchX, X } from "lucide-react";
import { useRef, useState } from "react";
import { t } from "../lib/i18n";

const SHORTCUTS = [
  { action: t("Search ADRs, SPECs, ideas and notes"), context: t("Anywhere in a workspace"), keys: [["⌘", "K"], ["Ctrl", "K"]], aliases: "cmd command control" },
  { action: t("Open a repository"), context: t("Home"), keys: [["⌘", "O"], ["Ctrl", "O"]], aliases: "cmd command control" },
  { action: t("Open Help"), context: "macOS", keys: [["⌘", "?"]], aliases: "cmd command" },
  { action: t("Move through results and open one"), context: t("Search"), keys: [["↑", "↓", "Enter"]], aliases: "arrow up down return arriba abajo" },
  { action: t("Go forward, back, or leave the tour"), context: t("Tour"), keys: [["←", "→", "Esc"]], aliases: "arrow left right escape izquierda derecha" },
  { action: t("Close search or the model picker"), context: t("Search · Model picker"), keys: [["Esc"]], aliases: "escape" },
];

function normal(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

export function ShortcutsScreen({ repo, onBack }: { repo: string; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const terms = normal(query.trim()).split(/[\s+]+/).filter(Boolean);
  const rows = SHORTCUTS.filter(({ action, context, keys, aliases }) => {
    const text = normal([action, context, keys.flat().join(" "), ...keys.map((sequence) => sequence.join("")), aliases].join(" "));
    return terms.every((term) => text.includes(term));
  });
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <main className="studio-support-screen" data-testid="keyboard-shortcuts">
      <header className="studio-support-heading">
        <p>{repo} / {t("Help")}</p>
        <h1>{t("Keyboard shortcuts")}</h1>
        <p>{t("Six shortcuts cover search, opening a repository, Help and the tour.")}</p>
        <button type="button" className="studio-support-button" onClick={onBack}><ArrowLeft size={14} />{t("Team board")}</button>
      </header>
      <div className="studio-shortcuts-controls">
        <div className="studio-shortcuts-search">
          <Search size={16} aria-hidden />
          <input ref={search} type="text" placeholder={t("Search by action or key")} aria-label={t("Search by action or key")}
            value={query} onChange={(event) => setQuery(event.target.value)} />
          {query && <button type="button" onClick={clear} aria-label={t("Clear search")}><X size={15} /></button>}
        </div>
        <span role="status">{terms.length ? t("{0} of {1}", rows.length, SHORTCUTS.length) : t("{0} shortcuts", rows.length)}</span>
        <p>{t("On Windows and Linux, Ctrl replaces ⌘ where shown.")}</p>
      </div>
      {rows.length ? (
        <div className="studio-shortcuts-results">
          <table>
            <thead><tr><th scope="col">{t("Action")}</th><th scope="col">{t("Where it works")}</th><th scope="col">{t("Keys")}</th></tr></thead>
            <tbody>
              {rows.map(({ action, context, keys }) => (
                <tr key={action}>
                  <th scope="row">{action}</th>
                  <td>{context}</td>
                  <td>
                    <span className="studio-shortcuts-keys">
                      {keys.map((sequence, index) => (
                        <span key={sequence.join("")}>
                          {index > 0 && <span aria-hidden> / </span>}
                          {sequence.map((key) => <kbd key={key}>{key}</kbd>)}
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="studio-shortcuts-empty studio-support-panel">
          <span><SearchX size={20} aria-hidden /></span>
          <h2>{t("No shortcuts match “{0}”", query.trim())}</h2>
          <p>{t("Search by action or by key, like “search” or “Esc”.")}</p>
          <button type="button" className="studio-support-button" onClick={clear}><X size={14} />{t("Clear search")}</button>
        </div>
      )}
    </main>
  );
}
