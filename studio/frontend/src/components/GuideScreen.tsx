/// <reference types="vite/client" />
import { Compass } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import guide from "../../../../docs/guide/working-with-conclave-studio.md?raw";
import { Button } from "@/components/ui/button";
import { lang, t } from "../lib/i18n";
import { Toolbar } from "./Toolbar";

/** GitHub's anchor for a heading, so the guide's own table of contents links work in the app. */
export function anchor(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
}

function text(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(text).join("");
  if (children && typeof children === "object" && "props" in children) return text((children.props as { children?: ReactNode }).children);
  return "";
}

/**
 * The developer guide (docs/guide/working-with-conclave-studio.md), bundled with the app so it
 * reads offline. Links inside the guide scroll to their section; links to other repository
 * files are shown as text, since the app has no browser to open them in.
 */
/** `onTour` is left out where no repository is open, since the tour walks through one. */
export function GuideScreen({ section, onTour }: { section?: string; onTour?: () => void }) {
  const body = useRef<HTMLDivElement>(null);
  const jump = (id: string) => {
    body.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start" });
  };
  useEffect(() => {
    if (section) jump(section);
    else if (body.current) body.current.scrollTop = 0;
  }, [section]);
  const heading = (Tag: "h2" | "h3") =>
    function Heading({ children }: { children?: ReactNode }) {
      return <Tag id={anchor(text(children))}>{children}</Tag>;
    };
  return (
    <main data-tour="guide" className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Developer guide")} breadcrumb="docs/guide/working-with-conclave-studio.md">
        {onTour && (
          <Button variant="outline" size="sm" onClick={onTour}>
            <Compass />
            {t("Take the tour")}
          </Button>
        )}
      </Toolbar>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
        <article className="prose-doc prose-guide mx-auto max-w-[760px] px-8 py-8">
          {lang() === "es" && <p className="rounded-lg bg-subtle px-3 py-2 text-xs text-ink-2">{t("The guide is in English, like the rest of the repository's documentation.")}</p>}
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              h2: heading("h2"),
              h3: heading("h3"),
              a: ({ href, children }) =>
                href?.startsWith("#") ? (
                  <a
                    href={href}
                    onClick={(e) => {
                      e.preventDefault();
                      jump(href.slice(1));
                    }}
                  >
                    {children}
                  </a>
                ) : (
                  <span title={href}>{children}</span>
                ),
            }}
          >
            {guide}
          </Markdown>
        </article>
      </div>
    </main>
  );
}
