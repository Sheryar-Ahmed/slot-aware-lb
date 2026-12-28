import { CARD, cardMiddle, counterIn, counterOut, drawFrame, podDoor, POD, proxyOut, SLOT, SWITCH, TO_POD, USER_X, wire, type Point, type Request } from "./flow.ts";
import { COLOR } from "./style.ts";

/**
 * One request, before and after the fix, drawn with the animation's own code.
 * The jobs are a small fixed example, so every count in the picture adds up.
 */
const SENT = [
  [0, 2, 1, 1],
  [2, 1, 0, 0],
  [2, 0, 1, 0],
] as const;

/** The jobs already running at time `t`. */
function running(t: number): Request[] {
  const used = [0, 0, 0, 0];
  return SENT.flatMap((pods, proxy) =>
    pods.flatMap((jobs, pod) =>
      Array.from({ length: jobs }, () => {
        const slot = used[pod]!++;
        const done = 800 + ((proxy * 5 + pod * 3 + slot * 7) % 9) * 200;
        return job({ proxy, pod, slot, kind: (proxy + pod + slot) % 3, arrive: t - done, end: t - done + 3000 });
      }),
    ),
  );
}

const job = (part: Pick<Request, "proxy" | "pod" | "slot" | "kind" | "arrive" | "end">): Request => ({
  ...part,
  start: part.arrive - 1200,
  decide: part.arrive - 700,
  viaCounter: false,
  duration: part.end - part.arrive,
  refused: false,
});

const path = (points: readonly [Point, Point][], color: string): string =>
  `<path d="${points.map(([a, b]) => wire(a, b)).join("")}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`;

const user: Point = { x: USER_X + 18, y: cardMiddle(0) };
const cardIn: Point = { x: CARD.x, y: cardMiddle(0) };

export function renderBefore(): string {
  const t = 0;
  const refused = { ...job({ proxy: 0, pod: 0, slot: -1, kind: 1, arrive: t - 180, end: t - 180 }), refused: true };
  return drawFrame([...running(t), refused], t, {
    caption: "Proxy A thinks pod 1 is empty. It is full, so the request is refused.",
    under: [path([[user, cardIn], [proxyOut(0), podDoor(0)]], COLOR.red)],
    over: [`<circle cx="${CARD.x + 28}" cy="${CARD.y + 84}" r="19" fill="none" stroke="${COLOR.red}" stroke-width="3.5"/>`],
  });
}

export function renderAfter(): string {
  const t = SWITCH + TO_POD;
  const pod = 3;
  const served = { ...job({ proxy: 0, pod, slot: 1, kind: 1, arrive: t - 300, end: t + 2700 }), viaCounter: true };
  const y = POD.y + pod * POD.step;
  const door = podDoor(pod);
  return drawFrame([...running(t), served], t, {
    caption: "One counter sees every job, so it picks pod 4. The request is served.",
    under: [path([[user, cardIn], [proxyOut(0), counterIn], [counterOut, door]], COLOR.green)],
    over: [
      `<rect x="${POD.x}" y="${y}" width="${POD.width}" height="${POD.height}" rx="10" fill="none" stroke="${COLOR.green}" stroke-width="4"/>`,
      `<rect x="${POD.x + 16 + SLOT.size + SLOT.gap - 4}" y="${y + 39}" width="${SLOT.size + 8}" height="${SLOT.size + 8}" rx="9" fill="none" stroke="${COLOR.green}" stroke-width="3"/>`,
      `<circle cx="${door.x}" cy="${door.y}" r="15" fill="${COLOR.green}" stroke="${COLOR.card}" stroke-width="3"/><path d="M-6 0L-2 5L6 -5" transform="translate(${door.x} ${door.y})" fill="none" stroke="${COLOR.card}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
    ],
  });
}
