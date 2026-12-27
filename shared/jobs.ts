import { createRng, exponential, standardNormal, streamSeed } from "./rng.ts";

export interface Job {
  id: number;
  /** Arrival time in ms from the start of the run. */
  at: number;
  /** How long the job holds a slot, in ms. */
  ms: number;
}

export interface Workload {
  pods: number;
  slots: number;
  /** Offered work as a share of all slots. 0.7 means 70%. */
  load: number;
  durationMs: number;
  seed: number;
  meanMs: number;
  /** Spread of the log-normal. Higher means a longer tail. */
  sigma: number;
  maxMs: number;
}

export const DEFAULTS = { pods: 12, slots: 4, meanMs: 1500, sigma: 0.9, maxMs: 8000 } as const;

function normalCdf(x: number): number {
  // Abramowitz and Stegun 26.2.17, error below 7.5e-8.
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly =
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) * poly;
  return x >= 0 ? 1 - tail : tail;
}

/** Mean of a log-normal whose values are capped at `cap`. */
function cappedMean(mu: number, sigma: number, cap: number): number {
  const a = (Math.log(cap) - mu) / sigma;
  return Math.exp(mu + (sigma * sigma) / 2) * normalCdf(a - sigma) + cap * (1 - normalCdf(a));
}

/** The cap pulls the mean down, so solve for the mu that gives the mean we asked for. */
export function solveMu(meanMs: number, sigma: number, capMs: number): number {
  if (meanMs >= capMs) throw new Error("meanMs must be below maxMs");
  let low = Math.log(meanMs) - 10;
  let high = Math.log(capMs) + 10;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (cappedMean(mid, sigma, capMs) < meanMs) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function arrivalsPerSecond(w: Pick<Workload, "pods" | "slots" | "load" | "meanMs">): number {
  return (w.load * w.pods * w.slots * 1000) / w.meanMs;
}

/**
 * Random (Poisson) arrivals, because independent callers do not arrive on an
 * even beat. Even spacing would flatter slot-aware routing: in the simulator it
 * cuts refusals for approach C at 85% load from about 3.6% to 1.1%.
 */
export function createJobs(w: Workload): Job[] {
  const arrivals = createRng(streamSeed(w.seed, "arrivals"));
  const sizes = createRng(streamSeed(w.seed, "sizes"));
  const gapMs = 1000 / arrivalsPerSecond(w);
  const mu = solveMu(w.meanMs, w.sigma, w.maxMs);
  const jobs: Job[] = [];
  for (let at = exponential(arrivals, gapMs); at < w.durationMs; at += exponential(arrivals, gapMs)) {
    const ms = Math.min(w.maxMs, Math.exp(mu + w.sigma * standardNormal(sizes)));
    jobs.push({ id: jobs.length, at, ms: Math.max(1, Math.round(ms)) });
  }
  return jobs;
}
