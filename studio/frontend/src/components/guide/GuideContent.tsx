import { Maximize2, X } from "lucide-react";
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { t } from "../../lib/i18n";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";

const IMAGE_ROOT = "../../../../../docs/guide/";
const illustrations = import.meta.glob("../../../../../docs/guide/images/manual/*/*.webp", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
}) as Record<string, string>;

function illustrationUrl(src: string | undefined): string | undefined {
  if (!src?.startsWith("./images/manual/")) return undefined;
  return illustrations[IMAGE_ROOT + src.slice(2)];
}

function ManualFigure({ url, alt, caption }: { url: string; alt: string; caption?: string }) {
  const imageName = alt || t("Illustration");
  return (
    <figure className="studio-manual-figure">
      <Dialog>
        <DialogTrigger type="button" className="studio-manual-figure-trigger" aria-label={t("Enlarge illustration: {0}", imageName)}>
          <img src={url} alt={alt} loading="lazy" decoding="async" width={1360} height={854} />
          <span aria-hidden><Maximize2 size={15} /></span>
        </DialogTrigger>
        <DialogContent className="studio-manual-image-dialog" showCloseButton={false}>
          <div className="studio-manual-image-header">
            <DialogTitle>{imageName}</DialogTitle>
            <DialogClose type="button" className="studio-support-button" aria-label={t("Close")}><X size={16} /></DialogClose>
          </div>
          <img src={url} alt={alt} width={1360} height={854} />
          {caption && <DialogDescription>{caption}</DialogDescription>}
        </DialogContent>
      </Dialog>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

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
  const chapterAnchors = new Map([...source.matchAll(/^<!-- chapter: ([a-z0-9-]+) -->\r?\n## ([^\r\n]+)$/gm)]
    .map(([, id, title]) => [anchor(title), id]));
  const heading = (Tag: "h2" | "h3") =>
    function Heading({ children }: { children?: ReactNode }) {
      const name = anchor(text(children));
      return <Tag id={Tag === "h2" ? chapterAnchors.get(name) ?? name : name}>{children}</Tag>;
    };
  return <Markdown remarkPlugins={[remarkGfm]} skipHtml
    components={{
      h2: heading("h2"),
      h3: heading("h3"),
      p: ({ node, children }) => {
        const child = node?.children.length === 1 ? node.children[0] : undefined;
        if (child?.type !== "element" || child.tagName !== "img") return <p>{children}</p>;
        const { src, alt, title } = child.properties;
        const url = typeof src === "string" ? illustrationUrl(src) : undefined;
        if (!url) return <p>{children}</p>;
        return <ManualFigure url={url} alt={typeof alt === "string" ? alt : ""} caption={typeof title === "string" ? title : undefined} />;
      },
      img: ({ src, alt }) => {
        const url = illustrationUrl(src);
        return url ? <img src={url} alt={alt ?? ""} loading="lazy" decoding="async" width={1360} height={854} /> : null;
      },
      a: ({ href, children }) => href?.startsWith("#") ? (
        <a href={href} onClick={(event) => { event.preventDefault(); jump(href.slice(1)); }}>{children}</a>
      ) : <span title={href}>{children}</span>,
    }}>
    {source}
  </Markdown>;
}
