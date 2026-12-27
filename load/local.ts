import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createJobs, DEFAULTS, type Job } from "../shared/jobs.ts";
import { createRng, randomInt, streamSeed } from "../shared/rng.ts";
import { mean, percent } from "../shared/stats.ts";
import { APPROACHES } from "../simulator/approaches.ts";
import { simulate } from "../simulator/sim.ts";
import { invalidReasons, replay, summarise } from "./runner.ts";
import type { HostMessage } from "./workers-host.ts";

/**
 * Local check: real workers over real HTTP. The runner picks a random worker
 * itself, standing in for a Kubernetes Service. It does not test kube-proxy.
 */
const CELLS = [
  { approach: "A", load: 0.5 },
  { approach: "A", load: 0.7 },
  { approach: "E", load: 0.7 },
] as const;
const SEEDS = [1, 2, 3, 4, 5, 6];
const WARMUP_MS = 15_000;
const DURATION_MS = 90_000;
/** Largest accepted gap between measured and predicted refusals. */
const TOLERANCE = 0.005;

const { pods, slots } = DEFAULTS;
const cells = CELLS.flatMap((cell) => SEEDS.map((seed) => ({ ...cell, seed })));

const host = fork(fileURLToPath(new URL("./workers-host.ts", import.meta.url)));
const hostSays = async <K extends HostMessage["kind"]>(kind: K): Promise<Extract<HostMessage, { kind: K }>> => {
  const [message] = (await once(host, "message", { signal: AbortSignal.timeout(20_000) })) as [HostMessage];
  if (message.kind !== kind) throw new Error(`expected ${kind}, got ${message.kind}`);
  return message as Extract<HostMessage, { kind: K }>;
};

try {
  const queueOf = (id: (typeof CELLS)[number]["approach"]): number => {
    const { queue } = APPROACHES[id];
    return queue.kind === "none" ? 0 : queue.waitMs;
  };
  const ready = hostSays("ready");
  host.send({ fleets: cells.map((c) => ({ pods, slots, queueMs: queueOf(c.approach) })) });
  const { ports } = await ready;

  console.log(`${cells.length} runs side by side, ${DURATION_MS / 1000} s each, first ${WARMUP_MS / 1000} s ignored`);
  const runs = await Promise.all(
    cells.map(async (cell, i) => {
      const jobs = createJobs({ ...DEFAULTS, load: cell.load, durationMs: DURATION_MS, seed: cell.seed });
      const pick = createRng(streamSeed(cell.seed, "live-routing"));
      // Chosen up front, one draw per job, so the simulator can repeat this exact routing.
      const chosen = jobs.map(() => randomInt(pick, pods));
      const target = (job: Job): string => `http://127.0.0.1:${ports[i]![chosen[job.id]!]!}`;
      // Reusing connections is safe here because the pod is chosen for every request.
      return { ...cell, jobs, records: await replay(jobs, target, true) };
    }),
  );
  const answer = hostSays("totals");
  host.send("totals");
  const totals = (await answer).fleets;

  const results = runs.map(({ approach, load, seed, jobs, records }, i) => {
    const summary = summarise(records, pods * slots, WARMUP_MS);
    // Same jobs and same routing, so luck plays no part in the comparison.
    const rng = createRng(streamSeed(seed, "live-routing"));
    const expected = simulate(jobs, { pods, slots }, APPROACHES[approach], rng).filter((o) => o.job.at >= WARMUP_MS);
    const predictedShare = expected.filter((o) => !o.served).length / expected.length;
    return {
      approach,
      load,
      seed,
      summary,
      predictedShare,
      matches: Math.abs(summary.refusedShare - predictedShare) <= TOLERANCE,
      invalid: invalidReasons(records, summary, totals[i]!),
    };
  });

  const dir = new URL(`../results/local-${new Date().toISOString().slice(0, 19).replaceAll(":", "")}/`, import.meta.url);
  mkdirSync(dir, { recursive: true });
  const settings = { pods, slots, seeds: SEEDS, warmupMs: WARMUP_MS, durationMs: DURATION_MS, node: process.version, platform: process.platform };
  writeFileSync(new URL("summary.json", dir), JSON.stringify({ settings, results }, null, 2));
  for (const run of runs) {
    const name = `${run.approach}-${run.load * 100}-seed${run.seed}.jsonl`;
    writeFileSync(new URL(name, dir), run.records.map((r) => JSON.stringify(r)).join("\n"));
  }

  const row = (values: string[]): string => values.map((v, i) => v.padEnd([10, 7, 6, 10, 10, 11, 9, 9][i] ?? 8)).join("");
  console.log(row(["approach", "load", "seed", "requests", "refused", "predicted", "matches", "missed", "notes"]));
  for (const r of results) {
    console.log(
      row([
        r.approach,
        percent(r.load, 0),
        String(r.seed),
        String(r.summary.requests),
        percent(r.summary.refusedShare),
        percent(r.predictedShare),
        r.matches ? "yes" : "NO",
        percent(r.summary.missedCapacityShare, 0),
        r.invalid.join("; ") || "valid",
      ]),
    );
  }
  for (const cell of CELLS) {
    const group = results.filter((r) => r.approach === cell.approach && r.load === cell.load);
    const requests = group.reduce((n, r) => n + r.summary.requests, 0);
    const refused = group.reduce((n, r) => n + r.summary.refusedByWorker + r.summary.refusedByProxy, 0);
    console.log(
      `${cell.approach} at ${percent(cell.load, 0)}: measured ${percent(refused / requests)} of ${requests}, ` +
        `predicted ${percent(mean(group.map((r) => r.predictedShare)))}, lag p99 max ${Math.max(...group.map((r) => r.summary.lagP99Ms)).toFixed(0)} ms, ` +
        `wait p99 ${mean(group.map((r) => r.summary.waitP99Ms)).toFixed(0)} ms`,
    );
  }
  const failed = results.filter((r) => r.invalid.length > 0 || !r.matches);
  console.log(failed.length === 0 ? "PASS: every run is valid and matches its prediction" : `CHECK: ${failed.length} runs need a look`);
  process.exitCode = failed.length === 0 ? 0 : 1;
} finally {
  if (host.connected) host.disconnect();
}
