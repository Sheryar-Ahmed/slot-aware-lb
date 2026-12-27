import { COLOR, svg, text } from "./style.ts";

export interface Bar {
  name: string;
  detail: string;
  /** Refused requests out of 100. */
  refused: number;
  highlight?: boolean;
}

export function renderBars(bars: readonly Bar[], title: string, note: string): string {
  const row = 66;
  const top = 92;
  const left = 330;
  const scale = 420 / Math.max(...bars.map((b) => b.refused));
  const height = top + bars.length * row + 10;
  const label = bars.map((b) => `${b.name}: ${b.refused.toFixed(1)}`).join(". ");
  return svg(900, height, `${title} ${label}`, [
    text(28, 40, title, { size: 23, weight: 700 }),
    text(28, 66, note, { size: 15, fill: COLOR.muted }),
    ...bars.flatMap((bar, i) => {
      const y = top + i * row;
      const width = bar.refused * scale;
      const r = Math.min(5, width);
      return [
        text(left - 18, y + 27, bar.name, { size: 17, weight: 700, anchor: "end" }),
        text(left - 18, y + 47, bar.detail, { size: 14, fill: COLOR.muted, anchor: "end" }),
        `<path d="M${left} ${y + 12}h${(width - r).toFixed(1)}a${r} ${r} 0 0 1 ${r} ${r}v${36 - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${(width - r).toFixed(1)}z" fill="${COLOR.red}"/>`,
        text(left + width + 14, y + 38, bar.refused.toFixed(bar.refused === 0 ? 0 : 1), { size: 24, weight: 700, fill: bar.highlight ? COLOR.green : COLOR.ink }),
      ];
    }),
    `<line x1="${left}" x2="${left}" y1="${top + 4}" y2="${height - 14}" stroke="${COLOR.line}" stroke-width="2"/>`,
  ]);
}
