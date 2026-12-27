import type { Job } from "../shared/jobs.ts";
import { randomInt, type Rng } from "../shared/rng.ts";

export type Routing =
  | { kind: "random" }
  /** Compare `choices` random pods, possibly the same one twice. Each proxy counts only the requests it sent itself. */
  | { kind: "least-request"; proxies: number; choices: number }
  /** One balancer that sees every pod's slots. */
  | { kind: "slot-aware" };

export type Queue =
  | { kind: "none" }
  | { kind: "per-pod"; waitMs: number }
  | { kind: "shared"; waitMs: number };

export interface Approach {
  routing: Routing;
  queue: Queue;
}

export interface Outcome {
  job: Job;
  served: boolean;
  /** Pod that served the job, or that refused it. -1 if a shared queue gave up on it. */
  pod: number;
  waitMs: number;
  /** True when the job was refused although another pod had a free slot at that moment. */
  missedCapacity: boolean;
}

interface Departure {
  at: number;
  pod: number;
  proxy: number;
}

interface Waiting {
  job: Job;
  proxy: number;
}

class DepartureHeap {
  #items: Departure[] = [];

  get next(): Departure | undefined {
    return this.#items[0];
  }

  push(item: Departure): void {
    const items = this.#items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent]!.at <= items[i]!.at) break;
      [items[parent], items[i]] = [items[i]!, items[parent]!];
      i = parent;
    }
  }

  pop(): Departure | undefined {
    const items = this.#items;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) return top;
    items[0] = last;
    for (let i = 0; ; ) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < items.length && items[left]!.at < items[smallest]!.at) smallest = left;
      if (right < items.length && items[right]!.at < items[smallest]!.at) smallest = right;
      if (smallest === i) return top;
      [items[i], items[smallest]] = [items[smallest]!, items[i]!];
      i = smallest;
    }
  }
}

/** Index of the lowest value, choosing at random between ties. */
function lowest(values: readonly number[], rng: Rng): number {
  let best = 0;
  let ties = 1;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! < values[best]!) {
      best = i;
      ties = 1;
    } else if (values[i] === values[best] && randomInt(rng, ++ties) === 0) {
      best = i;
    }
  }
  return best;
}

export function simulate(
  jobs: readonly Job[],
  fleet: { pods: number; slots: number },
  approach: Approach,
  rng: Rng,
): Outcome[] {
  const { pods, slots } = fleet;
  const { routing, queue } = approach;
  if (queue.kind === "shared" && routing.kind !== "slot-aware") {
    throw new Error("a shared queue needs slot-aware routing");
  }
  if (queue.kind === "per-pod" && routing.kind !== "random") {
    throw new Error("per-pod queues are only modelled with random routing");
  }

  const proxies = routing.kind === "least-request" ? routing.proxies : 1;
  const active = new Array<number>(pods).fill(0);
  const sentBy = Array.from({ length: proxies }, () => new Array<number>(pods).fill(0));
  const waiting: Waiting[][] = Array.from({ length: queue.kind === "per-pod" ? pods : 1 }, () => []);
  const departures = new DepartureHeap();
  const outcomes: Outcome[] = [];
  let busy = 0;

  const start = (now: number, pod: number, item: Waiting): void => {
    active[pod]! += 1;
    sentBy[item.proxy]![pod]! += 1;
    busy += 1;
    departures.push({ at: now + item.job.ms, pod, proxy: item.proxy });
    outcomes.push({ job: item.job, served: true, pod, waitMs: now - item.job.at, missedCapacity: false });
  };

  const refuse = (job: Job, pod: number, waitMs: number, missedCapacity: boolean): void => {
    outcomes.push({ job, served: false, pod, waitMs, missedCapacity });
  };

  const advance = (now: number): void => {
    while (departures.next !== undefined && departures.next.at <= now) {
      const done = departures.pop()!;
      active[done.pod]! -= 1;
      sentBy[done.proxy]![done.pod]! -= 1;
      busy -= 1;
      if (queue.kind === "none") continue;
      const line = waiting[queue.kind === "per-pod" ? done.pod : 0]!;
      while (line.length > 0) {
        const item = line.shift()!;
        if (item.job.at + queue.waitMs >= done.at) {
          start(done.at, done.pod, item);
          break;
        }
        // Free slots elsewhere at the expiry moment are not reconstructed here.
        refuse(item.job, queue.kind === "per-pod" ? done.pod : -1, queue.waitMs, false);
      }
    }
  };

  const choosePod = (proxy: number): number => {
    if (routing.kind === "random") return randomInt(rng, pods);
    if (routing.kind === "slot-aware") return lowest(active, rng);
    let best = randomInt(rng, pods);
    const counts = sentBy[proxy]!;
    // Envoy draws each candidate independently, so it can compare a pod with itself.
    for (let n = 1; n < routing.choices; n++) {
      const other = randomInt(rng, pods);
      if (counts[other]! < counts[best]!) best = other;
    }
    return best;
  };

  for (const job of jobs) {
    advance(job.at);
    // No draw for a single proxy, so random routing uses exactly one draw per job.
    const proxy = proxies === 1 ? 0 : randomInt(rng, proxies);
    const pod = choosePod(proxy);
    if (active[pod]! < slots) start(job.at, pod, { job, proxy });
    else if (queue.kind === "none") refuse(job, pod, 0, busy < pods * slots);
    else waiting[queue.kind === "per-pod" ? pod : 0]!.push({ job, proxy });
  }
  advance(Infinity);

  return outcomes.sort((a, b) => a.job.id - b.job.id);
}
