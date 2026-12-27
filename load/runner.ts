import { Agent, request } from "node:http";
import type { Job } from "../shared/jobs.ts";
import { percent, quantile } from "../shared/stats.ts";

export interface RequestRecord {
  id: number;
  /** When the job was due, in ms from the start. */
  due: number;
  sent: number;
  finished: number;
  ms: number;
  /** HTTP status, or 0 when the request failed without an answer. */
  status: number;
  worker: string;
  waitMs: number;
}

/** Returns the base URL for a job. With a load balancer this is always the same URL. */
export type Target = (job: Job) => string;

/**
 * Sends every job at its planned time, whether or not earlier ones finished.
 * Waiting for answers first would slow the load down exactly when the system
 * struggles, and hide the problem.
 */
export async function replay(jobs: readonly Job[], target: Target, keepAlive: boolean): Promise<RequestRecord[]> {
  const agent = new Agent({ keepAlive, maxSockets: Infinity });
  const start = performance.now();
  const now = (): number => performance.now() - start;

  const send = (job: Job): Promise<RequestRecord> =>
    new Promise((resolve) => {
      const sent = now();
      const finish = (status: number, worker: string, waitMs: number): void =>
        resolve({ id: job.id, due: job.at, sent, finished: now(), ms: job.ms, status, worker, waitMs });
      const req = request(`${target(job)}/work?ms=${job.ms}`, { method: "POST", agent }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", () => finish(0, "", 0));
        res.on("end", () => {
          let waitMs = 0;
          try {
            waitMs = Number((JSON.parse(Buffer.concat(chunks).toString()) as { waitMs?: number }).waitMs ?? 0);
          } catch {
            // A proxy may answer with an HTML error page. The status is what counts.
          }
          finish(res.statusCode ?? 0, String(res.headers["x-worker"] ?? ""), waitMs);
        });
      });
      req.on("error", () => finish(0, "", 0));
      req.end();
    });

  try {
    return await Promise.all(
      jobs.map(
        (job) =>
          new Promise<RequestRecord>((resolve) => {
            setTimeout(() => void send(job).then(resolve), Math.max(0, job.at - now()));
          }),
      ),
    );
  } finally {
    agent.destroy();
  }
}

export interface Summary {
  requests: number;
  served: number;
  /** Refused by a worker (429). */
  refusedByWorker: number;
  /** Refused by a proxy (503). */
  refusedByProxy: number;
  errors: number;
  refusedShare: number;
  /** Share of refusals that happened while some slot in the fleet was free. */
  missedCapacityShare: number;
  totalP50Ms: number;
  totalP99Ms: number;
  waitP99Ms: number;
  /** Total time minus the job itself: queueing, wherever it happens, plus overhead. */
  addedP99Ms: number;
  lagP99Ms: number;
}

export function summarise(records: readonly RequestRecord[], totalSlots: number, warmupMs: number): Summary {
  const measured = records.filter((r) => r.due >= warmupMs);
  const served = measured.filter((r) => r.status === 200);
  const refusedByWorker = measured.filter((r) => r.status === 429);
  const refusedByProxy = measured.filter((r) => r.status === 503);
  const refused = [...refusedByWorker, ...refusedByProxy];

  // Warm-up jobs still hold slots, so occupancy uses every record.
  const holds = records.filter((r) => r.status === 200).map((r) => ({ from: r.finished - r.ms, to: r.finished }));
  const missed = refused.filter((r) => {
    const busy = holds.filter((h) => h.from <= r.finished && h.to > r.finished).length;
    return busy < totalSlots;
  });

  const total = served.map((r) => r.finished - r.due);
  return {
    requests: measured.length,
    served: served.length,
    refusedByWorker: refusedByWorker.length,
    refusedByProxy: refusedByProxy.length,
    errors: measured.length - served.length - refused.length,
    refusedShare: measured.length === 0 ? 0 : refused.length / measured.length,
    missedCapacityShare: refused.length === 0 ? 0 : missed.length / refused.length,
    totalP50Ms: quantile(total, 0.5),
    totalP99Ms: quantile(total, 0.99),
    waitP99Ms: quantile(served.map((r) => r.waitMs), 0.99),
    addedP99Ms: quantile(served.map((r) => r.finished - r.due - r.ms), 0.99),
    lagP99Ms: quantile(measured.map((r) => r.sent - r.due), 0.99),
  };
}

export interface WorkerTotals {
  served: number;
  refused: number;
}

/** Room for work that spills over the edges of the measured window. */
export const FLOOR_SLACK = 0.02;

/** Share of these exact jobs that cannot fit into the slots, whatever the approach. */
export function refusalFloor(jobs: readonly Job[], totalSlots: number, warmupMs: number, durationMs: number): number {
  const work = jobs.filter((j) => j.at >= warmupMs).reduce((sum, j) => sum + j.ms, 0);
  const offered = work / (totalSlots * (durationMs - warmupMs));
  return Math.max(0, 1 - 1 / offered);
}

export interface Expected {
  /** How many different workers must have answered. */
  workers?: number;
  /** False when a 503 can only mean a fault, because this proxy never refuses. */
  proxyRefuses?: boolean;
  /** Busiest 10 s of the machine, from 0 to 1. */
  cpuPeak?: number;
  /** Smallest share that has to be refused, because the work does not fit. */
  floor?: number;
}

/** Reasons to throw a run away. An empty list means it counts. */
export function invalidReasons(
  records: readonly RequestRecord[],
  summary: Summary,
  workers: WorkerTotals,
  expected: Expected = {},
): string[] {
  const reasons: string[] = [];
  if (summary.requests === 0) reasons.push("no requests were measured");
  if (summary.lagP99Ms > 100) reasons.push(`requests were sent late (p99 ${summary.lagP99Ms.toFixed(0)} ms)`);
  if (summary.errors > 0) reasons.push(`${summary.errors} requests failed without a clear answer`);
  if (expected.proxyRefuses === false && summary.refusedByProxy > 0) {
    reasons.push(`${summary.refusedByProxy} unexpected 503 answers from the proxy`);
  }
  if (expected.proxyRefuses === true && summary.refusedByWorker > 0) {
    // Not a fault to discard: it means the proxy overfilled a worker, which is a finding.
    console.warn(`note: workers refused ${summary.refusedByWorker} requests the proxy should have held back`);
  }
  if (expected.cpuPeak !== undefined && expected.cpuPeak > 0.8) {
    reasons.push(`machine CPU reached ${percent(expected.cpuPeak, 0)}`);
  }
  if (expected.floor !== undefined && summary.refusedShare < expected.floor - FLOOR_SLACK) {
    reasons.push(`refused ${percent(summary.refusedShare)}, below the possible minimum of ${percent(expected.floor)}`);
  }
  const seen = new Set(records.map((r) => r.worker).filter(Boolean)).size;
  if (expected.workers !== undefined && seen !== expected.workers) {
    reasons.push(`${seen} of ${expected.workers} workers were used`);
  }
  const count = (status: number): number => records.filter((r) => r.status === status).length;
  const gap = Math.abs(workers.served - count(200)) + Math.abs(workers.refused - count(429));
  if (gap > records.length * 0.005) {
    reasons.push(`worker and runner totals differ by ${gap} (${percent(gap / records.length)})`);
  }
  return reasons;
}
