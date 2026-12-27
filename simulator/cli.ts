import { pooledRefusal, randomRoutingRefusal } from "../shared/erlang.ts";
import { createJobs, DEFAULTS } from "../shared/jobs.ts";
import { createRng, streamSeed } from "../shared/rng.ts";
import { mean, percent, quantile } from "../shared/stats.ts";
import { APPROACHES } from "./approaches.ts";
import { simulate } from "./sim.ts";

const LOADS = [0.5, 0.7, 0.85, 1.1];
const SEEDS = [1, 2, 3, 4, 5];
const DURATION_MS = 60 * 60 * 1000;
const WARMUP_MS = 60 * 1000;

const { pods, slots } = DEFAULTS;
console.log(`Predicted refusals: ${pods} pods x ${slots} slots, one simulated hour, ${SEEDS.length} seeds`);
console.log("Each cell: refused share / p99 wait of served jobs in seconds\n");

const row = (cells: string[]): string =>
  cells.map((cell, i) => (i === 0 ? cell.padEnd(38) : cell.padStart(14))).join("");
console.log(row(["", ...LOADS.map((l) => `${Math.round(l * 100)}%`)]));

for (const [id, approach] of Object.entries(APPROACHES)) {
  const cells = LOADS.map((load) => {
    const runs = SEEDS.map((seed) => {
      const jobs = createJobs({ ...DEFAULTS, load, durationMs: DURATION_MS, seed });
      const outcomes = simulate(jobs, { pods, slots }, approach, createRng(streamSeed(seed, "routing")));
      const measured = outcomes.filter((o) => o.job.at >= WARMUP_MS);
      const served = measured.filter((o) => o.served);
      return {
        refused: 1 - served.length / measured.length,
        wait: quantile(served.map((o) => o.waitMs), 0.99) / 1000,
      };
    });
    return `${percent(mean(runs.map((r) => r.refused)))} / ${mean(runs.map((r) => r.wait)).toFixed(2)}`;
  });
  console.log(row([`${id.padEnd(3)}${approach.label}`, ...cells]));
}

console.log("\nQueueing theory (Erlang B), no simulation involved");
console.log(row(["   Random pod (compare with A)", ...LOADS.map((l) => percent(randomRoutingRefusal(slots, l)))]));
console.log(row(["   One shared pool (compare with C)", ...LOADS.map((l) => percent(pooledRefusal(pods, slots, l)))]));
console.log(row(["   Lowest possible for any approach", ...LOADS.map((l) => percent(Math.max(0, 1 - 1 / l)))]));
