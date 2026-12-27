import { DEFAULTS, type Job } from "../shared/jobs.ts";
import { createRng, streamSeed } from "../shared/rng.ts";
import { mean, quantile } from "../shared/stats.ts";
import type { Approach } from "../simulator/sim.ts";
import { simulate } from "../simulator/sim.ts";

export interface Prediction {
  mean: number;
  /** Refused shares that chance alone would produce for these exact jobs. */
  range: readonly [number, number];
}

/** Repeats the routing many times over the same jobs. `coverage` 0.99 gives a 99% range. */
export function predictRefusals(
  jobs: readonly Job[],
  approach: Approach,
  options: { seed: number; warmupMs: number; repeats: number; coverage: number },
): Prediction {
  const { seed, warmupMs, repeats, coverage } = options;
  const shares = Array.from({ length: repeats }, (_, n) => {
    const outcomes = simulate(jobs, DEFAULTS, approach, createRng(streamSeed(n, `sim-${seed}`)));
    const measured = outcomes.filter((o) => o.job.at >= warmupMs);
    return measured.filter((o) => !o.served).length / measured.length;
  });
  const tail = (1 - coverage) / 2;
  return { mean: mean(shares), range: [quantile(shares, tail), quantile(shares, 1 - tail)] };
}
