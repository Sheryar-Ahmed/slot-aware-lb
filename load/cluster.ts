import { resolve4 } from "node:dns/promises";
import { isIP } from "node:net";
import { cpus } from "node:os";
import { createJobs, DEFAULTS } from "../shared/jobs.ts";
import { createRng, randomInt, streamSeed } from "../shared/rng.ts";
import { percent } from "../shared/stats.ts";
import { APPROACHES, type ApproachId } from "../simulator/approaches.ts";
import { watchCpu } from "./cpu.ts";
import { predictRefusals } from "./predict.ts";
import { invalidReasons, refusalFloor, replay, summarise, type WorkerTotals } from "./runner.ts";

/**
 * Runs inside the cluster. Sends the same jobs through each approach, one at a
 * time, and compares refusals with the simulator.
 */
interface Endpoint {
  /** Where requests go. */
  url: string;
  /** Name that resolves to every worker pod, or a comma-separated list of IPs. */
  pods: string;
}

const NAMESPACE = "slot-lb.svc.cluster.local";
const WORKERS = `worker-pods.${NAMESPACE}`;
const ENDPOINTS: Record<ApproachId, Endpoint> = {
  A: { url: `http://worker.${NAMESPACE}:8080`, pods: WORKERS },
  B1: { url: `http://envoy-1.${NAMESPACE}:8080`, pods: WORKERS },
  B8: { url: `http://envoy-8.${NAMESPACE}:8080`, pods: WORKERS },
  C: { url: `http://haproxy-no-queue.${NAMESPACE}:8080`, pods: WORKERS },
  D: { url: `http://haproxy-queue.${NAMESPACE}:8080`, pods: WORKERS },
  E: { url: `http://worker-queue.${NAMESPACE}:8080`, pods: `worker-queue-pods.${NAMESPACE}` },
};

/** Only these approaches refuse in the proxy. Anywhere else a 503 is a fault. */
const PROXY_REFUSES: readonly ApproachId[] = ["C", "D"];

/**
 * Real systems add small delays the simulator does not have, and D is predicted
 * to refuse exactly nothing. Half a percentage point keeps that from failing a run.
 */
const TOLERANCE = 0.005;

const list = (name: string, fallback: string): string[] =>
  (process.env[name] ?? fallback).split(",").map((s) => s.trim()).filter(Boolean);
const numbers = (name: string, fallback: string): number[] =>
  list(name, fallback).map((raw) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} has a bad value: "${raw}"`);
    return value;
  });

const ids = list("APPROACHES", Object.keys(APPROACHES).join(",")).map((id) => {
  if (!(id in APPROACHES)) throw new Error(`unknown approach "${id}"`);
  return id as ApproachId;
});
const loads = numbers("LOADS", "0.7");
const seeds = numbers("SEEDS", "1");
const durationMs = numbers("DURATION_S", "75")[0]! * 1000;
const warmupMs = numbers("WARMUP_S", "15")[0]! * 1000;
/** The full benchmark reports surprises instead of failing on them. */
const strict = process.env.STRICT !== "false";
if (warmupMs >= durationMs) throw new Error("WARMUP_S must be below DURATION_S");
const endpoints = { ...ENDPOINTS, ...(JSON.parse(process.env.ENDPOINTS ?? "{}") as Partial<typeof ENDPOINTS>) };

async function podIps(pods: string): Promise<string[]> {
  const names = pods.split(",");
  return names.every((n) => isIP(n)) ? names : resolve4(pods);
}

async function workerTotals(pods: string): Promise<WorkerTotals> {
  const ips = await podIps(pods);
  if (ips.length !== DEFAULTS.pods) throw new Error(`expected ${DEFAULTS.pods} workers, found ${ips.length}`);
  const pages = await Promise.all(ips.map(async (ip) => (await fetch(`http://${ip}:8080/metrics`)).text()));
  const sum = (outcome: string): number =>
    pages.reduce((n, page) => n + Number(new RegExp(`outcome="${outcome}"} (\\d+)`).exec(page)?.[1] ?? NaN), 0);
  return { served: sum("served"), refused: sum("refused") };
}

// Shuffled, so a machine that slows down over time does not always hurt the same approach.
const runs = loads.flatMap((load) => seeds.flatMap((seed) => ids.map((id) => ({ id, load, seed }))));
const order = createRng(streamSeed(seeds[0]!, `order-${loads.join()}`));
for (let i = runs.length - 1; i > 0; i--) {
  const j = randomInt(order, i + 1);
  [runs[i], runs[j]] = [runs[j]!, runs[i]!];
}

const results = [];
for (const { id, load, seed } of runs) {
  const jobs = createJobs({ ...DEFAULTS, load, durationMs, seed });
  const before = await workerTotals(endpoints[id].pods);
  // A new connection each time: kube-proxy picks a pod per connection, not per request.
  const stopCpu = watchCpu(warmupMs);
  const records = await replay(jobs, () => endpoints[id].url, false);
  const cpu = stopCpu();
  const after = await workerTotals(endpoints[id].pods);

  const summary = summarise(records, DEFAULTS.pods * DEFAULTS.slots, warmupMs);
  const floor = refusalFloor(jobs, DEFAULTS.pods * DEFAULTS.slots, warmupMs, durationMs);
  const predicted = predictRefusals(jobs, APPROACHES[id], { seed, warmupMs, repeats: 1000, coverage: 0.998 });
  const [low, high] = predicted.range;
  const withinRange = summary.refusedShare >= low - TOLERANCE && summary.refusedShare <= high + TOLERANCE;
  const invalid = invalidReasons(
    records,
    summary,
    { served: after.served - before.served, refused: after.refused - before.refused },
    { workers: DEFAULTS.pods, proxyRefuses: PROXY_REFUSES.includes(id), cpuPeak: cpu.peak10s, floor },
  );
  results.push({ approach: id, load, seed, summary, cpu, floor, predicted, withinRange, invalid });
  console.log(
    `${id.padEnd(3)} load ${percent(load, 0)} seed ${seed}: refused ${percent(summary.refusedShare)} of ${summary.requests}, ` +
      `predicted ${percent(predicted.mean)} (${percent(low)} to ${percent(high)}), ` +
      `p50 ${summary.totalP50Ms.toFixed(0)} ms, p99 ${summary.totalP99Ms.toFixed(0)} ms, CPU peak ${percent(cpu.peak10s, 0)}, ` +
      `${withinRange ? "within range" : "OUT OF RANGE"}, ${invalid.join("; ") || "valid"}`,
  );
}

const failed = results.filter((r) => !r.withinRange || r.invalid.length > 0);
console.log(`RESULT_JSON ${JSON.stringify({ settings: { ...DEFAULTS, durationMs, warmupMs, node: process.version, cpu: cpus()[0]?.model.trim(), cpuCount: cpus().length }, results })}`);
console.log(failed.length === 0 ? "PASS" : `FAIL: ${failed.length} of ${results.length} runs`);
process.exitCode = failed.length === 0 || !strict ? 0 : 1;
