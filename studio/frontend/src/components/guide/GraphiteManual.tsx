import { ArrowLeft, ArrowRight, BookOpen, Compass, FolderGit2, ListChecks, Search, SearchX, Workflow, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import spanish from "../../../../../docs/guide/working-with-conclave-studio.es.md?raw";
import { lang, t } from "../../lib/i18n";
import { anchor, GuideMarkdown, type GuideProps } from "./GuideContent";

type Chapter = { id: string; title: string; body: string };

function chapters(source: string): Chapter[] {
  const headings = [...source.matchAll(/^(?:<!-- chapter: ([a-z0-9-]+) -->\r?\n)?## ([^\r\n]+)$/gm)];
  return headings.map((heading, index) => ({
    id: heading[1] || anchor(heading[2]),
    title: heading[2].replace(/^\d+\. /, ""),
    body: source.slice(heading.index + heading[0].length, headings[index + 1]?.index).trim(),
  }));
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
}

const QUICK_START = [
  { id: "1-set-up", icon: FolderGit2, title: t("Set up your first repository"), detail: t("Connect a runtime and open your project.") },
  { id: "3-the-loop-idea--adr--spec--tasks--code--review", icon: Workflow, title: t("Take an idea to review"), detail: t("Follow the work from the board to QA.") },
  { id: "4-the-decision-inbox", icon: ListChecks, title: t("Review a decision"), detail: t("Read a proposal, answer questions and decide.") },
];

export function GraphiteManual({ source, section, onTour, onBack, repo }: GuideProps & { source: string }) {
  const english = chapters(source);
  const localized = lang() === "es" ? chapters(spanish) : english;
  const [selection, setSelection] = useState(section ?? "");
  const [query, setQuery] = useState("");
  const [original, setOriginal] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = localized.find((chapter) => chapter.id === selection);
  const index = current ? localized.indexOf(current) : -1;
  const reference = original && current ? english.find((chapter) => chapter.id === current.id) : undefined;
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const results = terms.length ? localized.filter(({ title, body }) => {
    const content = normalize(`${title} ${body}`);
    return terms.every((term) => content.includes(term));
  }) : [];
  useEffect(() => {
    setSelection(section ?? "");
    setQuery("");
    setOriginal(false);
  }, [section]);
  const go = (id: string) => {
    setSelection(id);
    setQuery("");
    setOriginal(false);
    body.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  const jump = (id: string) => {
    if (localized.some((chapter) => chapter.id === id)) go(id);
    else body.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start" });
  };
  const clear = () => {
    setQuery("");
    search.current?.focus();
  };
  return (
    <main data-tour="guide" className="studio-support-screen studio-manual">
      <header className="studio-support-heading studio-manual-heading">
        <p>{repo ? `${repo} / ` : ""}{t("Help")}</p>
        <h1>{t("Instruction manual")}</h1>
        <p>{t("Set up Studio, plan work and review what your team delivers.")}</p>
        {onBack && <button type="button" className="studio-support-button" onClick={onBack}><ArrowLeft size={14} />{repo ? t("Team board") : t("Home")}</button>}
      </header>
      <div className="studio-manual-layout">
        <nav aria-label={t("Manual chapters")} className="studio-manual-index">
          <div className="studio-shortcuts-search studio-manual-search">
            <Search size={15} aria-hidden />
            <input ref={search} type="search" placeholder={t("Search the manual")} aria-label={t("Search the manual")} value={query} onChange={(event) => setQuery(event.target.value)} />
            {query && <button type="button" onClick={clear} aria-label={t("Clear search")}><X size={14} /></button>}
          </div>
          <button type="button" aria-current={!selection && !terms.length ? "page" : undefined} onClick={() => go("")}><BookOpen size={15} />{t("Overview")}</button>
          <p className="studio-help-caption">{t("Chapters")}</p>
          {localized.map(({ id, title }) => <button key={id} type="button" aria-current={selection === id && !terms.length ? "page" : undefined} onClick={() => go(id)}>{title}</button>)}
        </nav>
        <div ref={body} className="studio-manual-body">
          {terms.length ? (
            <section className="studio-support-panel studio-manual-results">
              <h2 role="status">{t("Search results")} <span>{results.length}</span></h2>
              {results.length ? results.map(({ id, title }) => (
                <button type="button" key={id} onClick={() => go(id)}>{title}<ArrowRight size={15} /></button>
              )) : <div className="studio-shortcuts-empty">
                <SearchX size={23} aria-hidden /><p>{t("No chapters match “{0}”", query.trim())}</p>
                <button type="button" className="studio-support-button" onClick={clear}><X size={13} />{t("Clear search")}</button>
              </div>}
            </section>
          ) : current ? (
            <article className="studio-support-panel studio-manual-chapter" id={current.id}>
              <header>
                <button type="button" className="studio-support-button" onClick={() => go("")}><ArrowLeft size={14} />{t("Overview")}</button>
                <h2 ref={heading} tabIndex={-1}>{current.title}</h2>
                {lang() === "es" && english.some(({ id }) => id === current.id) && (
                  <button type="button" className="studio-manual-reference" onClick={() => setOriginal(!original)}>
                    {original ? t("Read in Spanish") : t("Read the full reference in English")}
                  </button>
                )}
              </header>
              <div lang={reference ? "en" : lang()} className="prose-doc prose-guide">
                <GuideMarkdown source={reference?.body ?? current.body} jump={jump} />
              </div>
              <footer className="studio-manual-pagination">
                {localized[index - 1] && <button type="button" className="studio-support-button" onClick={() => go(localized[index - 1].id)}><ArrowLeft size={14} />{t("Previous chapter")}</button>}
                {localized[index + 1] && <button type="button" className="studio-support-button" onClick={() => go(localized[index + 1].id)}>{t("Next chapter")}<ArrowRight size={14} /></button>}
              </footer>
            </article>
          ) : (
            <div className="studio-manual-overview">
              <section className="studio-support-panel studio-manual-intro">
                <span className="studio-manual-icon"><BookOpen size={23} aria-hidden /></span>
                <h2 ref={heading} tabIndex={-1}>{t("Work with Conclave Studio")}</h2>
                <p>{t("Your team drafts decisions, specs and code in the repository. You decide what moves forward.")}</p>
                <div className="studio-manual-intro-actions">
                  <button type="button" className="studio-support-button" onClick={() => go("prologue")}><BookOpen size={15} />{t("Read the prologue")}</button>
                  {onTour && <button type="button" className="studio-support-button" onClick={onTour}><Compass size={15} />{t("Take the tour")}</button>}
                </div>
              </section>
              <section className="studio-manual-start">
                <h2>{t("Start with a task")}</h2>
                <div>
                  {QUICK_START.map(({ id, icon: Icon, title, detail }) => (
                    <button type="button" key={id} onClick={() => go(id)}>
                      <span className="studio-manual-icon"><Icon size={17} aria-hidden /></span>
                      <strong>{title}</strong><small>{detail}</small><ArrowRight size={15} aria-hidden className="studio-manual-card-arrow" />
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
