import { useEffect, useId, useState } from "react";
import type { Diagram } from "../../data/architecture";
import { t } from "../../lib/i18n";

type RenderedDiagram = { svg: string } | { error: string };

export function ArchitectureDiagram({ diagram, tasks }: { diagram: Diagram; tasks: string[] }) {
  const reactId = useId();
  const [figure, setFigure] = useState<RenderedDiagram | null>(null);
  const highlight = tasks.length
    ? diagram.files.flatMap((file, index) => file.tasks.some((task) => tasks.includes(task)) ? [`style F${index} stroke:#ff9a57,stroke-width:3px`] : []).join("\n")
    : "";
  const source = diagram.mermaid + highlight;
  useEffect(() => {
    let open = true;
    setFigure(null);
    async function draw() {
      const { default: mermaid } = await import("mermaid");
      if (!open) return;
      const dark = document.documentElement.dataset.theme === "dark";
      const palette = getComputedStyle(document.documentElement);
      const color = (name: string, fallback: string) => palette.getPropertyValue(name).trim() || fallback;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        flowchart: { htmlLabels: false, useMaxWidth: false, nodeSpacing: 34, rankSpacing: 65 },
        themeVariables: {
          darkMode: dark,
          fontFamily: palette.getPropertyValue("--font-sans"),
          primaryTextColor: color("--text-primary", "#f4f3ed"),
          textColor: color("--text-primary", "#f4f3ed"),
          primaryColor: color("--bg-surface", "#1d1d1a"),
          primaryBorderColor: color("--border-strong", "#4a4941"),
          clusterBkg: color("--bg-subtle", "#191917"),
          clusterBorder: color("--border", "#32322d"),
          lineColor: color("--text-secondary", "#a7a69b"),
        },
      });
      const { svg } = await mermaid.render(`arch-${reactId.replace(/[^a-z0-9-]/gi, "")}`, source);
      if (open) setFigure({ svg });
    }
    void draw().catch((error: unknown) => {
      if (open) setFigure({ error: String(error) });
    });
    return () => { open = false; };
  }, [source, reactId]);

  if (!figure) return <p role="status" className="text-sm text-ink-2">{t("Drawing the diagram…")}</p>;
  if ("error" in figure) return <p role="alert" className="text-sm text-bad">{figure.error}</p>;
  // Only the strict-mode Mermaid output of the generated graph enters the document.
  return <div data-testid="architecture-diagram" className="studio-architecture-svg" dangerouslySetInnerHTML={{ __html: figure.svg }} />;
}
