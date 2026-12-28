import sharp from "sharp";
import { createRng } from "../shared/rng.ts";
import { COLOR, svg, text } from "./style.ts";

/**
 * Requests flowing without a pause: first through three proxies that count
 * separately, then through one shared counter. The routing rules are real, but
 * the load and the seed are chosen to show the problem in a few seconds.
 * The measured numbers are in results/.
 */
const WIDTH = 1000;
const HEIGHT = 570;
const FRAME_MS = 50;
export const SWITCH = 6000;
const END = 12_500;
const WARM_UP = 6000;
const SEED = 3;
const SLOTS = 4;
const PODS = [0, 1, 2, 3] as const;
const PROXIES = [
  { name: "Proxy A", color: "#257de0" },
  { name: "Proxy B", color: "#f47230" },
  { name: "Proxy C", color: "#6a4ce2" },
] as const;

/** Travel times in ms. */
const TO_PROXY = 450;
export const TO_POD = 750;
const TO_COUNTER = 300;
const FROM_COUNTER = 400;
const BOUNCE = 700;

export const USER_X = 44;
const BALANCER = { x: 112, y: 20, width: 226, height: 456 };
export const CARD = { x: 126, y: 66, width: 198, height: 118, step: 132 };
const CLUSTER = { x: 420, y: 20, width: 560, height: 456 };
const CLUSTER_FILL = "#f3f8fe";
const COUNTER = { x: 478, y: 172, width: 186, height: 172 };
export const POD = { x: 768, y: 66, width: 196, height: 92, step: 101 };
export const SLOT = { size: 32, gap: 8 };

export interface Point {
  x: number;
  y: number;
}

export interface Request {
  proxy: number;
  /** Which kind of job it is. Only changes the picture on the card. */
  kind: number;
  start: number;
  /** When a proxy or the counter picks the pod. */
  decide: number;
  viaCounter: boolean;
  duration: number;
  pod: number;
  arrive: number;
  slot: number;
  /** When it stops being counted: finished or refused. */
  end: number;
  refused: boolean;
}

export function runFlow(seed: number): Request[] {
  const rng = createRng(seed);
  const all: Request[] = [];
  for (let at = -WARM_UP; at < END; at += 130 + rng() * 170) {
    const viaCounter = at + TO_PROXY >= SWITCH;
    all.push({
      proxy: Math.floor(rng() * PROXIES.length),
      kind: all.length % ICONS.length,
      start: at,
      decide: at + TO_PROXY + (viaCounter ? TO_COUNTER : 0),
      viaCounter,
      duration: 1600 + rng() * 2200,
      pod: -1,
      arrive: Infinity,
      slot: -1,
      end: Infinity,
      refused: false,
    });
  }
  const steps = all.map((r) => ({ at: r.decide, r, arriving: false }));
  while (steps.length > 0) {
    steps.sort((a, b) => a.at - b.at);
    const { at, r, arriving } = steps.shift()!;
    if (!arriving) {
      const counts = PODS.map((pod) => countAt(all, at, pod, r.viaCounter ? undefined : r.proxy));
      const least = Math.min(...counts);
      const ties = PODS.filter((pod) => counts[pod] === least);
      r.pod = ties[Math.floor(rng() * ties.length)]!;
      r.arrive = at + (r.viaCounter ? FROM_COUNTER : TO_POD);
      steps.push({ at: r.arrive, r, arriving: true });
      continue;
    }
    const taken = new Set(all.filter((o) => o.slot >= 0 && o.pod === r.pod && o.end > at).map((o) => o.slot));
    const free = [0, 1, 2, 3].find((slot) => !taken.has(slot));
    if (free === undefined) {
      r.refused = true;
      r.end = at;
    } else {
      r.slot = free;
      r.end = at + r.duration;
    }
  }
  return all;
}

const countAt = (all: readonly Request[], at: number, pod: number, proxy?: number): number =>
  all.filter((r) => r.pod === pod && r.decide <= at && r.end > at && (proxy === undefined || r.proxy === proxy)).length;

const clamp = (n: number): number => Math.max(0, Math.min(1, n));
export const cardMiddle = (proxy: number): number => CARD.y + proxy * CARD.step + CARD.height / 2;
export const proxyOut = (proxy: number): Point => ({ x: CARD.x + CARD.width, y: cardMiddle(proxy) });
export const podDoor = (pod: number): Point => ({ x: POD.x, y: POD.y + pod * POD.step + POD.height / 2 });
export const counterIn: Point = { x: COUNTER.x, y: COUNTER.y + COUNTER.height / 2 };
export const counterOut: Point = { x: COUNTER.x + COUNTER.width, y: counterIn.y };

/** A connection leaves and arrives level, with a smooth bend in between. */
export const wire = (a: Point, b: Point): string => {
  const middle = (a.x + b.x) / 2;
  return `M${a.x} ${a.y}C${middle} ${a.y} ${middle} ${b.y} ${b.x} ${b.y}`;
};
const along = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * (1.5 * t * (1 - t) + t ** 3),
  y: a.y + (b.y - a.y) * (3 * t * t - 2 * t ** 3),
});

/** White pictures for a page, a video and an image, drawn around 0,0. */
const ICONS = [
  `<path d="M-6 -8h8l4 4v12h-12z" fill="#ffffff"/><path d="M-3 -1h6M-3 2h6M-3 5h4" stroke="#191919" stroke-width="1.3"/>`,
  `<path d="M-5 -7L7 0L-5 7z" fill="#ffffff"/>`,
  `<rect x="-8" y="-7" width="16" height="14" rx="2" fill="#ffffff"/><circle cx="-3.5" cy="-2.5" r="1.8" fill="#191919"/><path d="M-6 5L0 -1L3 2L5 0L7 5z" fill="#191919"/>`,
] as const;

const jobCard = (p: Point, kind: number, color: string, turn = 0): string =>
  `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(0)})"><rect x="-15" y="-13" width="30" height="26" rx="6" fill="${color}" stroke="${COLOR.card}" stroke-width="2"/>${ICONS[kind]}</g>`;

/** The connection a request is on, and how far along it is. */
function leg(r: Request, t: number): { from: Point; to: Point; share: number } {
  const out = proxyOut(r.proxy);
  if (t < r.start + TO_PROXY) return { from: { x: USER_X + 18, y: out.y }, to: out, share: (t - r.start) / TO_PROXY };
  if (!r.viaCounter) return { from: out, to: podDoor(r.pod), share: (t - r.decide) / TO_POD };
  if (t < r.decide) return { from: out, to: counterIn, share: 1 - (r.decide - t) / TO_COUNTER };
  return { from: counterOut, to: podDoor(r.pod), share: (t - r.decide) / FROM_COUNTER };
}

const person = (y: number): string =>
  `<g fill="${COLOR.muted}"><circle cx="${USER_X}" cy="${y - 11}" r="8"/><path d="M${USER_X - 15} ${y + 15}a15 15 0 0 1 30 0z"/></g>`;

/** A ship's wheel, for the cluster label. */
const wheel = (x: number, y: number): string => {
  const spokes = Array.from({ length: 7 }, (_, i) => {
    const angle = (i / 7) * 2 * Math.PI - Math.PI / 2;
    return `M0 0L${(11 * Math.cos(angle)).toFixed(1)} ${(11 * Math.sin(angle)).toFixed(1)}`;
  }).join("");
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${COLOR.blue}" stroke-width="2" stroke-linecap="round"><circle r="7"/><path d="${spokes}"/></g>`;
};

/** Extra parts for a still picture: lines under the cards, marks on top, and its own caption. */
export interface Still {
  caption: string;
  under: readonly string[];
  over: readonly string[];
}

export function drawFrame(all: readonly Request[], t: number, still?: Still): string {
  const shared = clamp((t - SWITCH + 300) / 300);
  const after = t >= SWITCH + TO_POD;
  const out: string[] = [
    `<rect x="${CLUSTER.x}" y="${CLUSTER.y}" width="${CLUSTER.width}" height="${CLUSTER.height}" rx="14" fill="${CLUSTER_FILL}" stroke="${COLOR.blue}" stroke-width="1.5" stroke-dasharray="7 5"/>`,
    wheel(CLUSTER.x + 28, CLUSTER.y + 25),
    text(CLUSTER.x + 48, CLUSTER.y + 31, "Kubernetes cluster", { size: 17, weight: 700 }),
    `<rect x="${BALANCER.x}" y="${BALANCER.y}" width="${BALANCER.width}" height="${BALANCER.height}" rx="14" fill="${COLOR.panel}" stroke="${COLOR.ink}" stroke-width="2"/>`,
    text(BALANCER.x + BALANCER.width / 2, BALANCER.y + 31, "Cloud load balancer", { size: 17, weight: 700, anchor: "middle" }),
    text(USER_X, 51, "Users", { size: 17, weight: 700, anchor: "middle" }),
  ];

  const lines = (paths: string[], opacity: number): string =>
    `<path d="${paths.join("")}" fill="none" stroke="#c6d0dc" stroke-width="2" opacity="${opacity.toFixed(2)}"/>`;
  out.push(lines(PROXIES.map((_, i) => wire({ x: USER_X + 18, y: cardMiddle(i) }, { x: CARD.x, y: cardMiddle(i) })), 1));
  if (shared < 1) out.push(lines(PROXIES.flatMap((_, i) => PODS.map((pod) => wire(proxyOut(i), podDoor(pod)))), 1 - shared));
  if (shared > 0) out.push(lines([...PROXIES.map((_, i) => wire(proxyOut(i), counterIn)), ...PODS.map((pod) => wire(counterOut, podDoor(pod)))], shared));

  if (still) out.push(...still.under);

  const moving = all.filter((r) => t >= r.start && t < r.arrive);
  // A short trail in the colour of the proxy shows which connection is in use.
  for (const r of moving) {
    const { from, to, share } = leg(r, t);
    const trail = Array.from({ length: 7 }, (_, i) => along(from, to, clamp(share - 0.22 + (0.22 * i) / 6)));
    out.push(`<polyline points="${trail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${PROXIES[r.proxy]!.color}" stroke-width="4" stroke-linecap="round" opacity="0.45"/>`);
  }
  for (const r of moving) {
    const { from, to, share } = leg(r, t);
    out.push(jobCard(along(from, to, share), r.kind, PROXIES[r.proxy]!.color));
  }

  PROXIES.forEach((_, i) => out.push(person(cardMiddle(i))));
  PROXIES.forEach((proxy, i) => {
    const y = CARD.y + i * CARD.step;
    out.push(
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="${COLOR.card}"/>`,
      `<g opacity="${(1 - 0.55 * shared).toFixed(2)}">`,
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="none" stroke="${proxy.color}" stroke-width="2.5"/>`,
      text(CARD.x + 14, y + 30, proxy.name, { size: 16, weight: 700 }),
      text(CARD.x + CARD.width - 14, y + 30, "I sent:", { size: 13, fill: COLOR.muted, anchor: "end" }),
      ...PODS.flatMap((pod) => [
        text(CARD.x + 28 + pod * 47, y + 62, `pod ${pod + 1}`, { size: 12, fill: COLOR.muted, anchor: "middle" }),
        text(CARD.x + 28 + pod * 47, y + 92, String(countAt(all, t, pod, i)), { size: 23, weight: 700, fill: proxy.color, anchor: "middle" }),
      ]),
      "</g>",
    );
  });

  if (shared > 0) {
    out.push(
      `<g opacity="${shared.toFixed(2)}">`,
      `<rect x="${COUNTER.x}" y="${COUNTER.y}" width="${COUNTER.width}" height="${COUNTER.height}" rx="12" fill="${COLOR.ink}"/>`,
      text(COUNTER.x + COUNTER.width / 2, COUNTER.y + 34, "One shared counter", { size: 16, weight: 700, fill: COLOR.card, anchor: "middle" }),
      text(COUNTER.x + COUNTER.width / 2, COUNTER.y + 55, "(HAProxy)", { size: 13, fill: "#c2c2c2", anchor: "middle" }),
      ...PODS.flatMap((pod) => [
        text(COUNTER.x + 27 + pod * 42, COUNTER.y + 94, `pod ${pod + 1}`, { size: 12, fill: "#c2c2c2", anchor: "middle" }),
        text(COUNTER.x + 27 + pod * 42, COUNTER.y + 124, String(countAt(all, t, pod)), { size: 25, weight: 700, fill: COLOR.card, anchor: "middle" }),
      ]),
      "</g>",
    );
  }

  for (const pod of PODS) {
    const y = POD.y + pod * POD.step;
    const inside = all.filter((r) => r.pod === pod && r.slot >= 0 && r.arrive <= t && r.end > t);
    const hit = all.some((r) => r.pod === pod && r.refused && t >= r.end && t < r.end + BOUNCE);
    const free = SLOTS - inside.length;
    out.push(
      `<rect x="${POD.x}" y="${y}" width="${POD.width}" height="${POD.height}" rx="10" fill="${COLOR.card}" stroke="${hit ? COLOR.red : COLOR.line}" stroke-width="${hit ? 4 : 1.5}"/>`,
      text(POD.x + 16, y + 28, `Pod ${pod + 1}`, { size: 16, weight: 700 }),
      text(POD.x + POD.width - 14, y + 28, free === 0 ? "full" : `${free} free`, { size: 14, weight: 600, fill: free === 0 ? COLOR.red : COLOR.green, anchor: "end" }),
    );
    for (let s = 0; s < SLOTS; s++) {
      const x = POD.x + 16 + s * (SLOT.size + SLOT.gap);
      const job = inside.find((r) => r.slot === s);
      const size = job ? SLOT.size * Math.min(clamp((t - job.arrive + 50) / 150), clamp((job.end - t) / 150)) : 0;
      if (size < SLOT.size) {
        out.push(`<rect x="${x}" y="${y + 43}" width="${SLOT.size}" height="${SLOT.size}" rx="6" fill="none" stroke="${COLOR.line}" stroke-width="1.5" stroke-dasharray="4 3"/>`);
      }
      if (!job) continue;
      const color = PROXIES[job.proxy]!.color;
      const done = clamp((t - job.arrive) / (job.end - job.arrive));
      out.push(
        `<g transform="translate(${x + SLOT.size / 2} ${y + 43 + SLOT.size / 2}) scale(${(size / SLOT.size).toFixed(2)})">`,
        `<rect x="-16" y="-16" width="32" height="32" rx="6" fill="${color}"/>`,
        `<g transform="translate(0 -3)">${ICONS[job.kind]}</g>`,
        `<rect x="-12" y="9" width="24" height="4" rx="2" fill="#ffffff" opacity="0.4"/><rect x="-12" y="9" width="${(24 * done).toFixed(1)}" height="4" rx="2" fill="#ffffff"/>`,
        "</g>",
      );
    }
  }

  // A refused request bounces off the full pod, turns red and tumbles away.
  for (const r of all) {
    if (!r.refused || t < r.end || t >= r.end + BOUNCE) continue;
    const s = (t - r.end) / BOUNCE;
    const door = podDoor(r.pod);
    const p = { x: door.x - 18 - 70 * s, y: door.y - 60 * s + 110 * s * s };
    out.push(
      `<g opacity="${(1 - s ** 3).toFixed(2)}">`,
      jobCard(p, r.kind, COLOR.red, -120 * s),
      // The outline keeps the word readable where it crosses a line.
      `<g stroke="${CLUSTER_FILL}" stroke-width="7" stroke-linejoin="round" paint-order="stroke">${text(p.x - 24, p.y + 5, "refused", { size: 15, weight: 700, fill: COLOR.red, anchor: "end" })}</g>`,
      "</g>",
    );
  }

  out.push(`<line x1="20" x2="980" y1="496" y2="496" stroke="${COLOR.line}" stroke-width="1.5"/>`);
  if (still) {
    out.push(...still.over, text(WIDTH / 2, 540, still.caption, { size: 24, weight: 700, anchor: "middle" }));
    return svg(WIDTH, HEIGHT, still.caption, out);
  }
  const refused = all.filter((r) => r.refused && r.viaCounter === after && r.end >= 0 && r.end <= t).length;
  out.push(
    text(20, 540, after ? "One shared counter: every request finds a free slot." : "Separate counts: some requests hit a full pod.", { size: 24, weight: 700 }),
    text(980, 540, `Refused: ${refused}`, { size: 26, weight: 700, fill: refused > 0 ? COLOR.red : COLOR.green, anchor: "end" }),
  );
  return svg(WIDTH, HEIGHT, "Requests flowing through a load balancer", out);
}

export async function renderFlow(file: string): Promise<string> {
  const all = runFlow(SEED);
  const count = END / FRAME_MS;
  const images = await Promise.all(
    Array.from({ length: count }, (_, i) =>
      sharp(Buffer.from(drawFrame(all, i * FRAME_MS))).flatten({ background: COLOR.card }).png().toBuffer(),
    ),
  );
  await sharp(images, { join: { animated: true } })
    // One delay per frame: a single number is applied to the first frame only.
    .gif({ delay: images.map(() => FRAME_MS), loop: 0, colours: 96, dither: 0, effort: 7 })
    .toFile(file);
  return `${count} frames, ${END / 1000} s`;
}
