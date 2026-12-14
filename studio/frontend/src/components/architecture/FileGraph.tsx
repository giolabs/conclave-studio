import { useId } from "react";
import { TriangleAlert } from "lucide-react";
import type { ArchitectureEdge, Diagram, Layer } from "../../data/architecture";
import { t } from "../../lib/i18n";

const layers = ["presentation", "application", "domain", "infrastructure"] as const;
const rowHeight = 82;
const top = 70;

type Lane = Layer | "unclassified";

export function layerLabel(layer: Lane | null) {
  switch (layer) {
    case "presentation": return t("Presentation");
    case "application": return t("Application");
    case "domain": return t("Domain");
    case "infrastructure": return t("Infrastructure");
    default: return t("Unclassified");
  }
}

export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export function FileGraph({ graph, layout, tasks, selectedEdge, onConflict, compact = false }: {
  graph: Diagram;
  layout: Diagram;
  tasks: string[];
  selectedEdge?: ArchitectureEdge;
  onConflict?: (edge: ArchitectureEdge) => void;
  compact?: boolean;
}) {
  const marker = useId();
  const visible = new Map(graph.files.map((file) => [file.path, file]));
  const lanes: Lane[] = [...layers];
  if (layout.files.some((file) => !file.layer)) lanes.push("unclassified");
  const positions = new Map<string, { lane: number; row: number }>();
  const groups = lanes.map((lane, laneIndex) => {
    const files = layout.files.filter((file) => (file.layer ?? "unclassified") === lane);
    return files.map((file, index) => {
      // Leave a row for the elbow where a layer has only proposed files.
      const row = index + Number(files.every((item) => item.change === "added"));
      positions.set(file.path, { lane: laneIndex, row });
      return { file, row };
    });
  });
  const rowCount = Math.max(selectedEdge || compact ? 2 : 3, ...Array.from(positions.values(), ({ row }) => row + 1));
  const height = top + rowCount * rowHeight + 38;
  const width = 1000;
  const laneWidth = width / lanes.length;
  const left = (lane: number) => (lane + 0.055) * laneWidth;
  const right = (lane: number) => (lane + 0.945) * laneWidth;
  const mid = (lane: number) => (lane + 0.5) * laneWidth;
  const y = (row: number) => top + row * rowHeight + 27;
  const matches = (owners: string[]) => tasks.length === 0 || owners.some((task) => tasks.includes(task));
  const connections = graph.edges.flatMap((edge) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) return [];
    const type = edge.conflicts.length ? "conflict" : edge.tasks.length ? "proposed" : "observed";
    const startY = y(from.row);
    const endY = y(to.row);
    const forward = from.lane < to.lane;
    const endX = forward ? left(to.lane) : right(to.lane);
    const startX = forward ? right(from.lane) : left(from.lane);
    const bendY = Math.max(startY, endY) + 35;
    const channel = laneWidth * 0.035;
    let path: string;
    if (from.lane === to.lane) {
      const outer = right(from.lane) + channel;
      path = `M ${right(from.lane)} ${startY} H ${outer} V ${endY + Number(from.row === to.row) * 12} H ${right(to.lane)}`;
    } else if (Math.abs(from.lane - to.lane) === 1 && startY === endY) {
      path = `M ${startX} ${startY} H ${endX}`;
    } else if (endY > startY) {
      const center = mid(from.lane);
      const direction = forward ? 1 : -1;
      path = `M ${center} ${startY + 24} V ${endY - 10} Q ${center} ${endY} ${center + direction * 12} ${endY} H ${endX}`;
    } else {
      const direction = forward ? 1 : -1;
      path = `M ${startX} ${startY} h ${direction * channel} V ${bendY} H ${endX - direction * channel} V ${endY} H ${endX}`;
    }
    return [{ edge, type, path, endY, midX: (mid(from.lane) + endX) / 2 }];
  });

  return (
    <div className="studio-architecture-graph-scroll">
      <div className="studio-architecture-graph" data-testid="architecture-diagram" style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))`, height }}>
        {lanes.map((lane, index) => {
          const files = groups[index];
          const dirs = [...new Set(files.map(({ file }) => file.path.slice(0, file.path.lastIndexOf("/") + 1)))].filter(Boolean);
          const directory = dirs.length === 1 ? dirs[0] : "";
          return <section className="studio-architecture-lane" key={lane} aria-label={layerLabel(lane)}>
            <h3>{layerLabel(lane)}</h3>
            <code title={directory}>{directory}</code>
            {compact && !files.length && <p className="studio-architecture-empty-layer">{t("No files observed")}</p>}
            {files.map(({ file, row }) => {
              const node = visible.get(file.path);
              if (!node) return null;
              return <div className="studio-architecture-node" key={file.path} title={file.path}
                data-change={node.change} data-highlight={tasks.length > 0 && matches(node.tasks)} data-dim={!matches(node.tasks)}
                style={{ top: top + row * rowHeight }}>
                <strong className="font-mono">{fileName(file.path)}</strong>
                <div>
                  <span>{node.change === "added" ? t("New") : node.change === "modified" ? t("Modified") : t("Observed")}</span>
                  {node.tasks.length > 0 && <code>{node.tasks.join(", ")}</code>}
                </div>
              </div>;
            })}
          </section>;
        })}
        <svg className="studio-architecture-edges" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            {(["observed", "proposed", "conflict"] as const).map((type) => <marker key={type} id={`${marker}-${type}`} markerWidth="7" markerHeight="8" refX="6" refY="4" orient="auto">
              <path data-type={type} d="M 1 1 L 6 4 L 1 7" fill="none" />
            </marker>)}
          </defs>
          {connections.map(({ edge, type, path }) => <path key={`${edge.from}:${edge.to}`} data-type={type}
            data-dim={!matches(edge.tasks)} data-selected={edge === selectedEdge}
            d={path} fill="none" vectorEffect="non-scaling-stroke" markerEnd={`url(#${marker}-${type})`} />)}
        </svg>
        <ul className="sr-only" aria-label={t("Dependencies")}>
          {graph.edges.map(({ from, to }) => <li key={`${from}:${to}`}>{from} → {to}</li>)}
        </ul>
        {onConflict && connections.map(({ edge, endY, midX }) => edge.conflicts.length > 0 && matches(edge.tasks) && (
          <button type="button" className="studio-architecture-edge-label" key={`${edge.from}:${edge.to}`}
            style={{ left: `${midX / width * 100}%`, top: endY }}
            title={`${edge.from} → ${edge.to}`} onClick={() => onConflict(edge)}>
            <span><TriangleAlert size={11} />{t("Rule conflict")}</span>
            <code>{[...edge.tasks, ...edge.conflicts.map(({ rule }) => rule)].join(" · ")}</code>
          </button>
        ))}
      </div>
    </div>
  );
}
