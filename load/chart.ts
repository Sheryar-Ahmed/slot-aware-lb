import type { ApproachId } from "../simulator/approaches.ts";
import type { Cell } from "./evaluate.ts";

/** Colours belong to approaches and stay the same if one is left out. */
const SERIES: Record<ApproachId, { color: string; name: string }> = {
  D: { color: "#257de0", name: "Slot-aware + shared queue" },
  A: { color: "#f47230", name: "Kubernetes Service" },
  C: { color: "#00b894", name: "Slot-aware, no queue" },
  B1: { color: "#f2a600", name: "Least request, 1 proxy" },
  B8: { color: "#ee7fac", name: "Least request, 8 proxies" },
  E: { color: "#008a17", name: "Service + queue in each pod" },
};
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#e7e7e7";
const AXIS = "#c2c2c2";

const WIDTH = 860;
const HEIGHT = 500;
const PLOT = { left: 56, right: 590, top: 84, bottom: 440 };
const LABEL_GAP = 20;

/** Moves labels apart just enough that none overlap, keeping their order. */
export function spreadLabels(wanted: readonly number[], gap: number, top: number, bottom: number): number[] {
  const order = wanted.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  let edge = top;
  for (const item of order) {
    item.y = Math.max(item.y, edge);
    edge = item.y + gap;
  }
  edge = bottom;
  for (const item of [...order].reverse()) {
    item.y = Math.min(item.y, edge);
    edge = item.y - gap;
  }
  const placed = new Array<number>(wanted.length);
  for (const { y, i } of order) placed[i] = y;
  return placed;
}

/** Refused requests against load. One line per approach, one small dot per run. */
export function renderChart(cells: readonly Cell[], note: string): string {
  const loads = [...new Set(cells.map((c) => c.load))].sort((a, b) => a - b);
  const low = loads[0]! - 0.03;
  const high = loads.at(-1)!;
  const top = Math.max(0.1, Math.ceil(Math.max(...cells.flatMap((c) => c.refused)) * 10) / 10);
  const x = (load: number): number => PLOT.left + ((load - low) / (high - low)) * (PLOT.right - PLOT.left);
  const y = (share: number): number => PLOT.bottom - (share / top) * (PLOT.bottom - PLOT.top);
  const at = (n: number): string => n.toFixed(1);
  const text = (tx: number, ty: number, size: number, fill: string, body: string, extra = ""): string =>
    `<text x="${at(tx)}" y="${at(ty)}" font-size="${size}" fill="${fill}"${extra}>${body}</text>`;

  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" ` +
      `font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" role="img" aria-labelledby="title desc">`,
    `<title id="title">Refused requests by load and approach</title>`,
    `<desc id="desc">${cells.map((c) => `${SERIES[c.approach].name} at ${Math.round(c.load * 100)}% load: ${(c.refusedMean * 100).toFixed(1)}% refused`).join(". ")}.</desc>`,
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`,
    text(20, 32, 18, INK, "Same pods, same requests, very different refusals", ` font-weight="600"`),
    text(20, 54, 13, MUTED, note),
    text(20, 74, 12, MUTED, "Refused requests"),
  ];
  for (let tick = 0; tick <= top + 1e-9; tick += 0.1) {
    out.push(
      `<line x1="${PLOT.left}" x2="${PLOT.right}" y1="${at(y(tick))}" y2="${at(y(tick))}" stroke="${tick === 0 ? AXIS : GRID}"/>`,
      text(PLOT.left - 8, y(tick) + 4, 12, MUTED, `${Math.round(tick * 100)}%`, ` text-anchor="end"`),
    );
  }
  for (const load of loads) out.push(text(x(load), PLOT.bottom + 20, 12, MUTED, `${Math.round(load * 100)}%`, ` text-anchor="middle"`));
  out.push(text((PLOT.left + PLOT.right) / 2, PLOT.bottom + 42, 12, MUTED, "Load, as a share of all slots", ` text-anchor="middle"`));

  const ids = (Object.keys(SERIES) as ApproachId[]).filter((id) => cells.some((c) => c.approach === id));
  const lines = ids.map((id) => cells.filter((c) => c.approach === id).sort((a, b) => a.load - b.load));
  lines.forEach((line, i) => {
    const { color } = SERIES[ids[i]!];
    const path = line.map((c) => `${at(x(c.load))},${at(y(c.refusedMean))}`).join(" ");
    out.push(`<polyline points="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`);
  });
  lines.forEach((line, i) => {
    const { color } = SERIES[ids[i]!];
    for (const cell of line) {
      for (const share of cell.refused) {
        out.push(`<circle cx="${at(x(cell.load))}" cy="${at(y(share))}" r="2.5" fill="${color}" fill-opacity="0.5"/>`);
      }
      out.push(`<circle cx="${at(x(cell.load))}" cy="${at(y(cell.refusedMean))}" r="4" fill="${color}" stroke="#ffffff" stroke-width="2" paint-order="stroke"/>`);
    }
  });

  const ends = lines.map((line) => line.at(-1)!);
  const labels = spreadLabels(ends.map((c) => y(c.refusedMean)), LABEL_GAP, PLOT.top, PLOT.bottom);
  ends.forEach((cell, i) => {
    const { color, name } = SERIES[cell.approach];
    const ly = labels[i]!;
    out.push(
      `<polyline points="${at(x(cell.load) + 8)},${at(y(cell.refusedMean))} ${PLOT.right + 24},${at(ly)} ${PLOT.right + 32},${at(ly)}" fill="none" stroke="${AXIS}"/>`,
      `<circle cx="${PLOT.right + 40}" cy="${at(ly)}" r="4" fill="${color}"/>`,
      text(PLOT.right + 50, ly + 4, 13, INK, `${name} <tspan fill="${MUTED}">${(cell.refusedMean * 100).toFixed(1)}%</tspan>`),
    );
  });
  out.push("</svg>");
  return `${out.join("\n")}\n`;
}
