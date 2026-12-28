import { COLOR, svg, text } from "./style.ts";

/**
 * One request, before and after the fix. The numbers are a small fixed example,
 * chosen so that every count in the picture adds up.
 */
const WIDTH = 900;
const HEIGHT = 540;
const PROXIES = [
  { name: "Proxy A", color: "#257de0", sent: [0, 2, 1, 1] },
  { name: "Proxy B", color: "#f47230", sent: [2, 1, 0, 0] },
  { name: "Proxy C", color: "#6a4ce2", sent: [2, 0, 1, 0] },
] as const;
const PODS = [0, 1, 2, 3] as const;
const SLOTS = 4;
const inPod = (pod: number): number => PROXIES.reduce((sum, p) => sum + p.sent[pod]!, 0);

const BOX = { x: 118, y: 24, width: 250, height: 426 };
const CARD = { x: 136, y: 66, width: 214, height: 112, step: 124 };
const COUNTER = { x: 432, y: 172, width: 190, height: 148 };
const POD = { x: 688, y: 30, width: 190, height: 90, step: 106 };
const SLOT = { size: 30, gap: 8 };

const START = { x: 46, y: CARD.y + CARD.height / 2 };
const AT_PROXY = { x: CARD.x + CARD.width, y: CARD.y + CARD.height / 2 };
const COUNTER_IN = { x: COUNTER.x, y: COUNTER.y + COUNTER.height / 2 };
const COUNTER_OUT = { x: COUNTER.x + COUNTER.width, y: COUNTER_IN.y };
const podIn = (pod: number): Point => ({ x: POD.x, y: POD.y + pod * POD.step + POD.height / 2 });

interface Point {
  x: number;
  y: number;
}

interface Scene {
  caption: string;
  /** Lines the request has travelled. */
  trail?: Point[];
  counter?: boolean;
  /** Proxy A's wrong count for pod 1 is circled. */
  circleZero?: boolean;
  refused?: boolean;
  served?: boolean;
}

/** A row of pod numbers with a count under each. */
function countTable(x: number, y: number, counts: readonly number[], color: string, step: number): string[] {
  return counts.flatMap((count, pod) => [
    text(x + pod * step, y, `pod ${pod + 1}`, { size: 12, fill: COLOR.muted, anchor: "middle" }),
    text(x + pod * step, y + 25, String(count), { size: 22, weight: 700, fill: color, anchor: "middle" }),
  ]);
}

export function drawScene(scene: Scene): string {
  const out: string[] = [];

  out.push(
    `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.width}" height="${BOX.height}" rx="14" fill="${COLOR.panel}" stroke="${COLOR.line}" stroke-width="1.5"/>`,
    text(BOX.x + BOX.width / 2, BOX.y + 27, "Cloud load balancer", { size: 17, weight: 700, anchor: "middle" }),
  );
  // Drawn before the cards, so the line passes behind them and never crosses a number.
  if (scene.trail && scene.trail.length > 1) {
    const color = scene.refused ? COLOR.red : COLOR.ink;
    out.push(
      `<polyline points="${scene.trail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/>`,
    );
  }

  PROXIES.forEach((proxy, i) => {
    const y = CARD.y + i * CARD.step;
    out.push(
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="${COLOR.card}"/>`,
      `<g opacity="${scene.counter ? 0.45 : 1}">`,
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="${COLOR.card}" stroke="${proxy.color}" stroke-width="2"/>`,
      `<circle cx="${CARD.x + 20}" cy="${y + 21}" r="7" fill="${proxy.color}"/>`,
      text(CARD.x + 34, y + 26, proxy.name, { size: 16, weight: 700 }),
      text(CARD.x + 14, y + 50, "“What I have sent:”", { size: 13, fill: COLOR.muted }),
      ...countTable(CARD.x + 32, y + 72, proxy.sent, proxy.color, 50),
      "</g>",
    );
  });
  if (scene.circleZero) {
    out.push(`<circle cx="${CARD.x + 32}" cy="${CARD.y + 90}" r="17" fill="none" stroke="${COLOR.red}" stroke-width="3"/>`);
  }

  if (scene.counter) {
    out.push(
      `<rect x="${COUNTER.x}" y="${COUNTER.y}" width="${COUNTER.width}" height="${COUNTER.height}" rx="12" fill="${COLOR.ink}"/>`,
      text(COUNTER.x + COUNTER.width / 2, COUNTER.y + 30, "One shared counter", { size: 16, weight: 700, fill: COLOR.card, anchor: "middle" }),
      text(COUNTER.x + COUNTER.width / 2, COUNTER.y + 50, "(HAProxy)", { size: 13, fill: "#c2c2c2", anchor: "middle" }),
      ...PODS.flatMap((pod) => [
        text(COUNTER.x + 29 + pod * 44, COUNTER.y + 82, `pod ${pod + 1}`, { size: 12, fill: "#c2c2c2", anchor: "middle" }),
        text(COUNTER.x + 29 + pod * 44, COUNTER.y + 110, String(inPod(pod) + (scene.served && pod === 3 ? 1 : 0)), { size: 24, weight: 700, fill: COLOR.card, anchor: "middle" }),
      ]),
      text(COUNTER.x + COUNTER.width / 2, COUNTER.y + 134, "jobs running now", { size: 12, fill: "#c2c2c2", anchor: "middle" }),
    );
  }

  for (const pod of PODS) {
    const y = POD.y + pod * POD.step;
    const full = inPod(pod) === SLOTS;
    const alert = pod === 0 && scene.refused;
    const good = pod === 3 && scene.served;
    out.push(
      `<rect x="${POD.x}" y="${y}" width="${POD.width}" height="${POD.height}" rx="10" fill="${COLOR.card}" stroke="${alert ? COLOR.red : good ? COLOR.green : COLOR.line}" stroke-width="${alert || good ? 4 : 1.5}"/>`,
      text(POD.x + 16, y + 28, `Pod ${pod + 1}`, { size: 16, weight: 700 }),
      text(POD.x + POD.width - 14, y + 28, full ? "full" : `${SLOTS - inPod(pod) - (scene.served && pod === 3 ? 1 : 0)} free`, {
        size: 14,
        weight: 600,
        fill: full ? COLOR.red : COLOR.green,
        anchor: "end",
      }),
    );
    const owners = PROXIES.flatMap((p) => new Array<string>(p.sent[pod]!).fill(p.color));
    if (scene.served && pod === 3) owners.push(COLOR.ink);
    for (let s = 0; s < SLOTS; s++) {
      const x = POD.x + 16 + s * (SLOT.size + SLOT.gap);
      const owner = owners[s];
      out.push(
        `<rect x="${x}" y="${y + 44}" width="${SLOT.size}" height="${SLOT.size}" rx="6" fill="${owner ?? COLOR.card}" stroke="${owner ?? COLOR.line}" stroke-width="1.5"${owner ? "" : ` stroke-dasharray="4 3"`}/>`,
      );
    }
  }

  out.push(text(START.x, START.y - 26, "request", { size: 13, fill: COLOR.muted, anchor: "middle" }));
  const badge = (at: Point, color: string, mark: string): string =>
    `<circle cx="${at.x}" cy="${at.y}" r="17" fill="${color}" stroke="${COLOR.card}" stroke-width="3"/><path d="${mark}" transform="translate(${at.x} ${at.y})" fill="none" stroke="${COLOR.card}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (scene.refused) out.push(badge(podIn(0), COLOR.red, "M-5 -5L5 5M5 -5L-5 5"));
  else if (scene.served) out.push(badge(podIn(3), COLOR.green, "M-6 0L-2 5L7 -5"));

  out.push(text(WIDTH / 2, 504, scene.caption, { size: 21, weight: 600, anchor: "middle" }));
  return svg(WIDTH, HEIGHT, scene.caption, out);
}

const WRONG_WAY: Point[] = [START, AT_PROXY, podIn(0)];
const RIGHT_WAY: Point[] = [START, AT_PROXY, COUNTER_IN, COUNTER_OUT, podIn(3)];

export const renderBefore = (): string =>
  drawScene({ caption: "Proxy A thinks pod 1 is empty. It is full, so the request is refused.", trail: WRONG_WAY, refused: true, circleZero: true });
export const renderAfter = (): string =>
  drawScene({ caption: "One counter sees every job, so it picks pod 4. The request is served.", trail: RIGHT_WAY, counter: true, served: true });
