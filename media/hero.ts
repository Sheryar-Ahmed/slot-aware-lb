import sharp from "sharp";
import { createJobs, DEFAULTS } from "../shared/jobs.ts";
import { createRng, streamSeed } from "../shared/rng.ts";
import { APPROACHES, type ApproachId } from "../simulator/approaches.ts";
import { simulate, type Outcome } from "../simulator/sim.ts";
import { COLOR, svg, text } from "./style.ts";

/**
 * The animation at the top of the README. Every dot is a request from the
 * simulator: the same requests on both sides, only the routing differs.
 */
const SEED = 1;
const LOAD = 0.7;
const WINDOW = { from: 20_000, length: 5_000 };
const SLOWDOWN = 2.5;
const FRAME_MS = 80;
const HOLD_FRAMES = 30;
/** Travel time from the balancer to a pod, in simulated ms. */
const TRAVEL_MS = 180;
const REFUSED_MS = 420;

const { pods, slots } = DEFAULTS;
const WIDTH = 900;
const HEIGHT = 510;
const PANEL = { width: 425, gap: 18, top: 14, height: 448 };
const POD = { width: 86, height: 58, gap: 12, columns: 4, top: 166 };
const SLOT = 14;

interface Placed extends Outcome {
  /** Index of the slot inside its pod. */
  slot: number;
}

/** The simulator counts slots per pod. For drawing, each job needs its own square. */
function placeInSlots(outcomes: readonly Outcome[]): Placed[] {
  const freeAt = Array.from({ length: pods }, () => new Array<number>(slots).fill(-1));
  const starts = outcomes.filter((o) => o.served).sort((a, b) => a.job.at + a.waitMs - (b.job.at + b.waitMs));
  const slotOf = new Map<number, number>();
  for (const o of starts) {
    const start = o.job.at + o.waitMs;
    const slot = freeAt[o.pod]!.findIndex((t) => t <= start + 1e-6);
    if (slot < 0) throw new Error("a pod held more jobs than it has slots");
    freeAt[o.pod]![slot] = start + o.job.ms;
    slotOf.set(o.job.id, slot);
  }
  return outcomes.map((o) => ({ ...o, slot: slotOf.get(o.job.id) ?? -1 }));
}

function run(id: ApproachId): Placed[] {
  const jobs = createJobs({ ...DEFAULTS, load: LOAD, durationMs: WINDOW.from + WINDOW.length, seed: SEED });
  return placeInSlots(simulate(jobs, DEFAULTS, APPROACHES[id], createRng(streamSeed(SEED, "routing"))));
}

const podX = (pod: number): number => 22 + (pod % POD.columns) * (POD.width + POD.gap);
const podY = (pod: number): number => POD.top + Math.floor(pod / POD.columns) * (POD.height + POD.gap);
const slotX = (o: Placed): number => podX(o.pod) + 9 + Math.max(0, o.slot) * (SLOT + 4) + SLOT / 2;
const slotY = (o: Placed): number => podY(o.pod) + 34 + SLOT / 2;
const ease = (t: number): number => 1 - (1 - t) ** 2;

function panel(outcomes: readonly Placed[], now: number, x: number, title: string, subtitle: string): string[] {
  const out = [
    `<g transform="translate(${x} ${PANEL.top})">`,
    `<rect width="${PANEL.width}" height="${PANEL.height}" rx="10" fill="${COLOR.panel}"/>`,
    text(PANEL.width / 2, 32, title, { size: 19, weight: 600, anchor: "middle" }),
    text(PANEL.width / 2, 55, subtitle, { size: 14, fill: COLOR.muted, anchor: "middle" }),
  ];
  const hub = { x: PANEL.width / 2, y: 96 };

  // Pods, with an outline that flashes when they turn a request away.
  const landed = (o: Placed): number => o.job.at + o.waitMs + TRAVEL_MS;
  const flashing = new Set(
    outcomes.filter((o) => !o.served && now >= landed(o) && now < landed(o) + REFUSED_MS).map((o) => o.pod),
  );
  let busy = 0;
  for (let pod = 0; pod < pods; pod++) {
    const refused = flashing.has(pod);
    out.push(
      `<rect x="${podX(pod)}" y="${podY(pod)}" width="${POD.width}" height="${POD.height}" rx="8" fill="${COLOR.card}" stroke="${refused ? COLOR.red : COLOR.line}" stroke-width="${refused ? 2.5 : 1}"/>`,
      text(podX(pod) + 9, podY(pod) + 22, refused ? "full!" : `pod ${pod + 1}`, {
        size: 12,
        fill: refused ? COLOR.red : COLOR.muted,
        weight: refused ? 600 : 400,
      }),
    );
    for (let s = 0; s < slots; s++) {
      const taken = outcomes.some((o) => o.served && o.pod === pod && o.slot === s && now >= landed(o) && now < landed(o) + o.job.ms);
      if (taken) busy += 1;
      out.push(
        `<rect x="${podX(pod) + 9 + s * (SLOT + 4)}" y="${podY(pod) + 34}" width="${SLOT}" height="${SLOT}" rx="3" fill="${taken ? COLOR.blue : COLOR.empty}"/>`,
      );
    }
  }

  out.push(
    `<rect x="${hub.x - 62}" y="${hub.y - 15}" width="124" height="30" rx="15" fill="${COLOR.ink}"/>`,
    text(hub.x, hub.y + 5, "load balancer", { size: 14, fill: COLOR.card, weight: 600, anchor: "middle" }),
  );

  // Requests on their way, then the refused ones dropping out.
  for (const o of outcomes) {
    const left = o.job.at + o.waitMs;
    if (now >= left && now < left + TRAVEL_MS) {
      const t = ease((now - left) / TRAVEL_MS);
      const [toX, toY] = o.served ? [slotX(o), slotY(o)] : [podX(o.pod) + POD.width / 2, podY(o.pod)];
      const [fromX, fromY] = [hub.x, hub.y + 15];
      out.push(`<circle cx="${(fromX + (toX - fromX) * t).toFixed(1)}" cy="${(fromY + (toY - fromY) * t).toFixed(1)}" r="6" fill="${COLOR.blue}"/>`);
    } else if (!o.served && now >= landed(o) && now < landed(o) + REFUSED_MS) {
      const t = (now - landed(o)) / REFUSED_MS;
      const cx = podX(o.pod) + POD.width - 14;
      const cy = podY(o.pod) + 17 - 5 * t;
      out.push(
        `<circle cx="${cx}" cy="${cy.toFixed(1)}" r="9" fill="${COLOR.red}"/>`,
        `<path d="M${cx - 3.5} ${(cy - 3.5).toFixed(1)}l7 7m0 -7l-7 7" stroke="${COLOR.card}" stroke-width="2" stroke-linecap="round"/>`,
      );
    }
  }

  const arrived = outcomes.filter((o) => o.job.at >= WINDOW.from && now >= landed(o));
  const refused = arrived.filter((o) => !o.served).length;
  out.push(
    text(28, 424, String(refused), { size: 44, weight: 700, fill: refused > 0 ? COLOR.red : COLOR.green }),
    text(90, 407, "requests refused", { size: 16, weight: 600 }),
    text(90, 426, `out of ${arrived.length}`, { size: 14, fill: COLOR.muted }),
    text(PANEL.width - 24, 407, `${pods * slots - busy} of ${pods * slots}`, { size: 16, weight: 600, anchor: "end" }),
    text(PANEL.width - 24, 426, "slots free right now", { size: 14, fill: COLOR.muted, anchor: "end" }),
    "</g>",
  );
  return out;
}

export async function renderHero(file: string): Promise<string> {
  const before = run("A");
  const after = run("D");
  const moving = Math.ceil((WINDOW.length * SLOWDOWN) / FRAME_MS);
  const frameAt = (i: number): Buffer => {
    const now = WINDOW.from + (Math.min(i, moving) * FRAME_MS) / SLOWDOWN;
    const left = (WIDTH - 2 * PANEL.width - PANEL.gap) / 2;
    return Buffer.from(
      svg(WIDTH, HEIGHT, "", [
        ...panel(before, now, left, "Kubernetes default", "picks a pod at random"),
        ...panel(after, now, left + PANEL.width + PANEL.gap, "Slot-aware", "picks a pod that has room"),
        text(WIDTH / 2, 492, `Each square is one job slot. Same requests on both sides. Simulated at ${LOAD * 100}% load, slowed down ${SLOWDOWN}x.`, {
          size: 14,
          fill: COLOR.muted,
          anchor: "middle",
        }),
      ]),
    );
  };

  const frames: Buffer[] = [];
  for (let i = 0; i <= moving; i++) frames.push(await sharp(frameAt(i)).flatten({ background: COLOR.card }).png().toBuffer());
  const delay = frames.map((_, i) => (i === frames.length - 1 ? FRAME_MS * HOLD_FRAMES : FRAME_MS));
  await sharp(frames, { join: { animated: true } }).gif({ delay, loop: 0, colours: 64, dither: 0, effort: 8 }).toFile(file);

  const share = (all: readonly Placed[]): string => {
    const seen = all.filter((o) => o.job.at >= WINDOW.from);
    return `${seen.filter((o) => !o.served).length} of ${seen.length}`;
  };
  return `${frames.length} frames. Refused: random ${share(before)}, slot-aware ${share(after)}`;
}
