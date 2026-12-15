/// <reference types="vite/client" />
import { Compass } from "lucide-react";
import { useEffect, useRef } from "react";
import guide from "../../../../docs/guide/working-with-conclave-studio.md?raw";
import { Button } from "@/components/ui/button";
import { lang, t } from "../lib/i18n";
import { Toolbar } from "./Toolbar";
import { graphiteEnabled, GraphiteTitleBar } from "./graphite/TitleBar";
import { GuideMarkdown, type GuideProps } from "./guide/GuideContent";
import { GraphiteManual } from "./guide/GraphiteManual";

export { anchor } from "./guide/GuideContent";

export function GuideScreen(props: GuideProps) {
  if (!graphiteEnabled()) return <ClassicGuide {...props} />;
  const manual = <GraphiteManual source={guide} {...props} />;
  return props.repo ? manual : (
    <div className="flex h-full flex-col">
      <GraphiteTitleBar title="Conclave Studio" themeControl />
      {manual}
    </div>
  );
}

/**
 * The developer guide (docs/guide/working-with-conclave-studio.md), bundled with the app so it
 * reads offline. Links inside the guide scroll to their section; links to other repository
 * files are shown as text, since the app has no browser to open them in.
 */
/** `onTour` is left out where no repository is open, since the tour walks through one. */
function ClassicGuide({ section, onTour }: GuideProps) {
  const body = useRef<HTMLDivElement>(null);
  const jump = (id: string) => {
    body.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: "start" });
  };
  useEffect(() => {
    if (section) jump(section);
    else if (body.current) body.current.scrollTop = 0;
  }, [section]);
  return (
    <main data-tour="guide" className="flex min-w-0 flex-1 flex-col">
      <Toolbar title={t("Instruction manual")} breadcrumb="docs/guide/working-with-conclave-studio.md">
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
          <GuideMarkdown source={guide} jump={jump} />
        </article>
      </div>
    </main>
  );
}
