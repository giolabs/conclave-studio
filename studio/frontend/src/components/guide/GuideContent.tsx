import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export interface GuideProps {
  section?: string;
  onTour?: () => void;
  onBack?: () => void;
  repo?: string;
}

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

export function GuideMarkdown({ source, jump }: { source: string; jump: (id: string) => void }) {
  const heading = (Tag: "h2" | "h3") =>
    function Heading({ children }: { children?: ReactNode }) {
      return <Tag id={anchor(text(children))}>{children}</Tag>;
    };
  return <Markdown remarkPlugins={[remarkGfm]}
    components={{
      h2: heading("h2"),
      h3: heading("h3"),
      a: ({ href, children }) => href?.startsWith("#") ? (
        <a href={href} onClick={(event) => { event.preventDefault(); jump(href.slice(1)); }}>{children}</a>
      ) : <span title={href}>{children}</span>,
    }}>
    {source}
  </Markdown>;
}
