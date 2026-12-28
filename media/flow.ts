import sharp from "sharp";
import { createRng } from "../shared/rng.ts";
import { COLOR, svg, text } from "./style.ts";

/**
 * Requests flowing without a pause: first through three proxies that count
 * separately, then through one shared counter. The routing rules are real, but
 * the load and the seed are chosen to show the problem in a few seconds.
 * The measured numbers are in results/.
 */
const WIDTH = 900;
const HEIGHT = 500;
const FRAME_MS = 50;
const SWITCH = 6000;
const END = 12_500;
const WARM_UP = 6000;
const SEED = 2;
const SLOTS = 4;
const PODS = [0, 1, 2, 3] as const;
const PROXIES = [
  { name: "Proxy A", color: "#257de0" },
  { name: "Proxy B", color: "#f47230" },
  { name: "Proxy C", color: "#6a4ce2" },
] as const;

/** Travel times in ms. */
const TO_PROXY = 450;
const TO_POD = 550;
const TO_COUNTER = 250;
const FROM_COUNTER = 400;
const BOUNCE = 600;

const CARD = { x: 104, y: 56, width: 196, height: 100, step: 122 };
const COUNTER = { x: 412, y: 146, width: 180, height: 164 };
const POD = { x: 686, y: 18, width: 190, height: 88, step: 104 };
const SLOT = { size: 30, gap: 8 };

interface Point {
  x: number;
  y: number;
}

interface Request {
  proxy: number;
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
const between = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const cardMiddle = (proxy: number): number => CARD.y + proxy * CARD.step + CARD.height / 2;
const podDoor = (pod: number): Point => ({ x: POD.x, y: POD.y + pod * POD.step + POD.height / 2 });
const dot = (p: Point, color: string, opacity = 1): string =>
  `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="9" fill="${color}" opacity="${opacity.toFixed(2)}"/>`;

function position(r: Request, t: number): Point {
  const out = { x: CARD.x + CARD.width, y: cardMiddle(r.proxy) };
  if (t < r.start + TO_PROXY) return between({ x: -12, y: out.y }, out, (t - r.start) / TO_PROXY);
  if (!r.viaCounter) return between(out, podDoor(r.pod), (t - r.decide) / TO_POD);
  const middle = COUNTER.y + COUNTER.height / 2;
  if (t < r.decide) return between(out, { x: COUNTER.x, y: middle }, 1 - (r.decide - t) / TO_COUNTER);
  return between({ x: COUNTER.x + COUNTER.width, y: middle }, podDoor(r.pod), (t - r.decide) / FROM_COUNTER);
}

export function drawFrame(all: readonly Request[], t: number): string {
  const shared = clamp((t - SWITCH + 300) / 300);
  const after = t >= SWITCH + TO_POD;
  const out: string[] = [];

  for (const r of all) {
    if (t >= r.start && t < r.arrive) out.push(dot(position(r, t), PROXIES[r.proxy]!.color));
  }

  out.push(text(CARD.x + CARD.width / 2, 36, "Cloud load balancer", { size: 17, weight: 700, anchor: "middle" }));
  PROXIES.forEach((proxy, i) => {
    const y = CARD.y + i * CARD.step;
    out.push(
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="${COLOR.card}"/>`,
      `<g opacity="${(1 - 0.55 * shared).toFixed(2)}">`,
      `<rect x="${CARD.x}" y="${y}" width="${CARD.width}" height="${CARD.height}" rx="10" fill="none" stroke="${proxy.color}" stroke-width="2.5"/>`,
      text(CARD.x + 14, y + 26, proxy.name, { size: 16, weight: 700 }),
      text(CARD.x + CARD.width - 14, y + 26, "I sent:", { size: 13, fill: COLOR.muted, anchor: "end" }),
      ...PODS.flatMap((pod) => [
        text(CARD.x + 28 + pod * 47, y + 52, `pod ${pod + 1}`, { size: 12, fill: COLOR.muted, anchor: "middle" }),
        text(CARD.x + 28 + pod * 47, y + 80, String(countAt(all, t, pod, i)), { size: 23, weight: 700, fill: proxy.color, anchor: "middle" }),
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
      const inset = (SLOT.size - size) / 2;
      out.push(`<rect x="${(x + inset).toFixed(1)}" y="${(y + 43 + inset).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="6" fill="${PROXIES[job.proxy]!.color}"/>`);
    }
  }

  // A refused request bounces off the full pod and falls away.
  for (const r of all) {
    if (!r.refused || t < r.end || t >= r.end + BOUNCE) continue;
    const s = (t - r.end) / BOUNCE;
    const door = podDoor(r.pod);
    const p = { x: door.x - 12 - 70 * s, y: door.y - 34 * s + 80 * s * s };
    out.push(
      `<g opacity="${(1 - s * s).toFixed(2)}">`,
      dot(p, COLOR.red),
      `<path d="M-4 -4L4 4M4 -4L-4 4" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" stroke="${COLOR.card}" stroke-width="2.5" stroke-linecap="round"/>`,
      "</g>",
    );
  }

  const refused = all.filter((r) => r.refused && r.viaCounter === after && r.end >= 0 && r.end <= t).length;
  out.push(
    `<line x1="24" x2="876" y1="436" y2="436" stroke="${COLOR.line}" stroke-width="1.5"/>`,
    text(24, 474, after ? "One shared counter: every request finds a free slot." : "Separate counts: some requests hit a full pod.", { size: 22, weight: 700 }),
    text(876, 474, `Refused: ${refused}`, { size: 24, weight: 700, fill: refused > 0 ? COLOR.red : COLOR.green, anchor: "end" }),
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
    .gif({ delay: images.map(() => FRAME_MS), loop: 0, colours: 64, dither: 0, effort: 7 })
    .toFile(file);
  return `${count} frames, ${END / 1000} s`;
}
