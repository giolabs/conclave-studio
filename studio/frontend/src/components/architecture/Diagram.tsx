import { useEffect, useId, useState } from "react";
import type { Diagram } from "../../data/architecture";
import { t } from "../../lib/i18n";
import { useTheme } from "../../lib/theme";

type RenderedDiagram = { svg: string } | { error: string };

export function ArchitectureDiagram({ diagram, tasks }: { diagram: Diagram; tasks: string[] }) {
  const reactId = useId();
  const [figure, setFigure] = useState<RenderedDiagram | null>(null);
  const [theme] = useTheme();
  const highlightedFiles = tasks.length
    ? diagram.files.flatMap((file, index) => file.tasks.some((task) => tasks.includes(task)) ? [index] : []).join(" ")
    : "";
  useEffect(() => {
    let open = true;
    setFigure(null);
    async function draw() {
      const { default: mermaid } = await import("mermaid");
      if (!open) return;
      const palette = getComputedStyle(document.documentElement);
      const color = (name: string, fallback: string) => palette.getPropertyValue(name).trim() || fallback;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        flowchart: { htmlLabels: false, useMaxWidth: true, nodeSpacing: 34, rankSpacing: 65 },
        themeVariables: {
          darkMode: theme === "dark",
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
      const accent = color("--accent", "#ff9a57");
      const highlight = highlightedFiles
        ? highlightedFiles.split(" ").map((index) => `style F${index} stroke:${accent},stroke-width:3px`).join("\n")
        : "";
      const source = diagram.mermaid + highlight;
      const { svg } = await mermaid.render(`arch-${reactId.replace(/[^a-z0-9-]/gi, "")}`, source);
      if (open) setFigure({ svg });
    }
    void draw().catch((error: unknown) => {
      if (open) setFigure({ error: String(error) });
    });
    return () => { open = false; };
  }, [diagram.mermaid, highlightedFiles, reactId, theme]);

  if (!figure) return <p role="status" className="text-sm text-ink-2">{t("Drawing the diagram…")}</p>;
  if ("error" in figure) return <p role="alert" className="text-sm text-bad">{figure.error}</p>;
  // Only the strict-mode Mermaid output of the generated graph enters the document.
  return <div data-testid="architecture-mermaid" className="studio-architecture-svg" dangerouslySetInnerHTML={{ __html: figure.svg }} />;
}
