import { COLOR, svg, text } from "./style.ts";

const box = (x: number, y: number, w: number, h: number, lines: string[], fill: string, ink: string, stroke = "none"): string =>
  [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
    ...lines.map((line, i) =>
      text(x + w / 2, y + h / 2 + 5 + (i - (lines.length - 1) / 2) * 19, line, { size: i === 0 ? 16 : 13, weight: i === 0 ? 600 : 400, fill: ink, anchor: "middle" }),
    ),
  ].join("\n");

const arrow = (d: string, color: string = COLOR.muted): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" marker-end="url(#${color === COLOR.red ? "red" : "grey"})"/>`;

const MARKERS = `<defs>${[["grey", COLOR.muted], ["red", COLOR.red]]
  .map(([id, color]) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`)
  .join("")}</defs>`;

/** What happens to one request. */
export function renderHowItWorks(): string {
  return svg(860, 330, "A request goes to the pod with most room. If all pods are full it waits up to 2 seconds. Only then is it refused.", [
    MARKERS,
    box(24, 48, 130, 60, ["New request"], COLOR.ink, COLOR.card),
    arrow("M154 78H226"),
    box(230, 48, 180, 60, ["Any free slot?"], COLOR.card, COLOR.ink, COLOR.ink),
    arrow("M410 66H636"),
    text(424, 56, "yes", { size: 14, fill: COLOR.muted }),
    box(640, 48, 196, 60, ["Pod with most room", "starts right away"], COLOR.blue, COLOR.card),
    arrow("M320 108V176"),
    text(330, 146, "no, all 48 are busy", { size: 14, fill: COLOR.muted }),
    box(230, 180, 180, 60, ["Wait in one line", "for up to 2 seconds"], COLOR.card, COLOR.ink, COLOR.ink),
    arrow("M410 198H540V92H636"),
    text(552, 150, "a slot frees up", { size: 14, fill: COLOR.muted }),
    arrow("M410 224H636", COLOR.red),
    text(424, 246, "still full after 2 seconds", { size: 14, fill: COLOR.muted }),
    box(640, 194, 196, 60, ["Refused", "come back later (503)"], COLOR.red, COLOR.card),
    text(430, 304, "The balancer allows 4 requests per pod, because each pod has 4 slots.", { size: 14, fill: COLOR.muted, anchor: "middle" }),
  ]);
}

/** Why "least busy" stops working with several proxies. */
export function renderBlindProxies(): string {
  const slot = (x: number, fill: string): string => `<rect x="${x}" y="150" width="26" height="26" rx="5" fill="${fill}"/>`;
  return svg(860, 290, "Two proxies each count only their own two requests. Together they fill all four slots, so the next request is refused.", [
    MARKERS,
    box(40, 40, 170, 60, ["Proxy 1", "I sent it 2 requests"], COLOR.blue, COLOR.card),
    box(650, 40, 170, 60, ["Proxy 2", "I sent it 2 requests"], COLOR.violet, COLOR.card),
    text(125, 130, "Looks half empty to me", { size: 15, weight: 600, anchor: "middle" }),
    text(735, 130, "Looks half empty to me", { size: 15, weight: 600, anchor: "middle" }),
    `<rect x="340" y="104" width="180" height="92" rx="10" fill="${COLOR.panel}" stroke="${COLOR.red}" stroke-width="2.5"/>`,
    text(430, 134, "This pod is full", { size: 16, weight: 600, fill: COLOR.red, anchor: "middle" }),
    ...[366, 400].map((x) => slot(x, COLOR.blue)),
    ...[434, 468].map((x) => slot(x, COLOR.violet)),
    arrow("M210 70H280V150H336", COLOR.red),
    arrow("M650 70H580V150H524", COLOR.red),
    text(430, 236, "Each proxy sees only its own traffic.", { size: 15, weight: 600, anchor: "middle" }),
    text(430, 258, "The more proxies you add, the closer “send it to the least busy pod” gets to a random guess.", { size: 14, fill: COLOR.muted, anchor: "middle" }),
  ]);
}

export interface Bar {
  name: string;
  detail: string;
  refused: number;
  highlight?: boolean;
}

/** Refused requests as horizontal bars, worst first. */
export function renderBars(bars: readonly Bar[], title: string, note: string): string {
  const row = 50;
  const top = 84;
  const left = 300;
  const scale = 470 / Math.max(...bars.map((b) => b.refused));
  const height = top + bars.length * row + 14;
  const label = bars.map((b) => `${b.name}, ${b.detail}: ${b.refused.toFixed(1)}%`).join(". ");
  return svg(860, height, `${title}. ${label}`, [
    text(24, 36, title, { size: 19, weight: 600 }),
    text(24, 60, note, { size: 14, fill: COLOR.muted }),
    `<line x1="${left}" x2="${left}" y1="${top}" y2="${height - 18}" stroke="${COLOR.line}"/>`,
    ...bars.flatMap((bar, i) => {
      const y = top + i * row;
      const width = Math.max(bar.refused * scale, 0);
      const r = Math.min(4, width);
      return [
        text(left - 14, y + 20, bar.name, { size: 15, weight: bar.highlight ? 700 : 500, anchor: "end" }),
        text(left - 14, y + 37, bar.detail, { size: 12, fill: COLOR.muted, anchor: "end" }),
        `<path d="M${left} ${y + 12}h${(width - r).toFixed(1)}a${r} ${r} 0 0 1 ${r} ${r}v${20 - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${(width - r).toFixed(1)}z" fill="${bar.highlight ? COLOR.blue : "#a3a3a3"}"/>`,
        text(left + width + 10, y + 28, `${bar.refused.toFixed(1)}%`, { size: 16, weight: 600 }),
      ];
    }),
  ]);
}
