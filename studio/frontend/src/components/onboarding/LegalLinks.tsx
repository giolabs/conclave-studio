import { X } from "lucide-react";
import { useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import privacy from "../../../../../PRIVACY.md?raw";
import terms from "../../../../../TERMS.md?raw";
import { openLink } from "../../lib/backend";
import { lang, t } from "../../lib/i18n";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../ui/dialog";

type LegalDocument = "privacy" | "terms";

const documents = { privacy, terms };
const references: Record<string, string> = {
  LICENSE: "https://github.com/giolabs/conclave-studio/blob/main/LICENSE",
  "https://www.gub.uy/unidad-reguladora-control-datos-personales/politicas-y-gestion/conoce-tus-derechos":
    "https://www.gub.uy/unidad-reguladora-control-datos-personales/politicas-y-gestion/conoce-tus-derechos",
};

function localizedDocument(document: LegalDocument) {
  const sections = documents[document].split("<!-- studio:es -->");
  return sections[lang() === "es" ? 1 : 0]
    .trim()
    .replace(/^#+[^\n]+\n/, "")
    .replace(/ · \[Español\]\(#[^)]+\)/, "")
    .trim();
}

export function LegalLinks() {
  const [document, setDocument] = useState<LegalDocument | null>(null);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  const open = (kind: LegalDocument, button: HTMLButtonElement) => {
    trigger.current = button;
    setError("");
    setDocument(kind);
  };

  return (
    <Dialog open={document !== null} onOpenChange={(visible) => { if (!visible) setDocument(null); }}>
      <div className="studio-legal-links">
        <button type="button" aria-haspopup="dialog" onClick={(event) => open("privacy", event.currentTarget)}>{t("Privacy")}</button>
        <button type="button" aria-haspopup="dialog" onClick={(event) => open("terms", event.currentTarget)}>{t("Terms of use")}</button>
      </div>
      <DialogContent className="studio-legal-dialog" showCloseButton={false} initialFocus={close} finalFocus={() => trigger.current}>
        <header className="studio-legal-header">
          <DialogTitle>{document === "terms" ? t("Terms of use") : t("Privacy")}</DialogTitle>
          <DialogClose ref={close} type="button" className="studio-support-button" aria-label={t("Close")}><X size={16} /></DialogClose>
        </header>
        {document && (
          <article key={document} className="studio-legal-document prose-guide" lang={lang()}>
            <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
              a: ({ href, children }) => {
                if (href === "PRIVACY.md") {
                  return <button type="button" onClick={() => {
                    setError("");
                    setDocument("privacy");
                    close.current?.focus();
                  }}>{children}</button>;
                }
                const url = href ? references[href] : undefined;
                if (!url) return <span>{children}</span>;
                return <a href={url} onClick={(event) => {
                  event.preventDefault();
                  setError("");
                  void openLink(url).catch((failure: unknown) => setError(String(failure)));
                }}>{children}</a>;
              },
            }}>{localizedDocument(document)}</Markdown>
            {error && <p role="alert" className="text-bad">{error}</p>}
          </article>
        )}
      </DialogContent>
    </Dialog>
  );
}
