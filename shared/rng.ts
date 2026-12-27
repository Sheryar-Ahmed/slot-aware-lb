/** Seeded random numbers, so every approach can be given exactly the same work. */
export type Rng = () => number;

/** mulberry32: small, fast and good enough for choosing pods and job sizes. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Independent stream per purpose: changing the routing never changes the jobs. */
export function streamSeed(seed: number, stream: string): number {
  let hash = 2166136261 ^ seed;
  for (const char of `${stream}:${seed}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

export function randomInt(rng: Rng, max: number): number {
  return Math.floor(rng() * max);
}

export function exponential(rng: Rng, mean: number): number {
  return -Math.log(1 - rng()) * mean;
}

export function standardNormal(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}
