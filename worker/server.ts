import { createServer, type Server, type ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { SlotPool } from "./slots.ts";

export interface WorkerOptions {
  id: string;
  slots: number;
  queueMs: number;
}

export interface Worker {
  server: Server;
  pool: SlotPool;
  /** Fail readiness so no new traffic is routed here. Work in progress continues. */
  drain(): void;
}

const MAX_JOB_MS = 60_000;

/**
 * Each request holds one slot for `ms`. It waits on a timer and does not burn
 * CPU, so results show the effect of routing and not of a busy machine.
 */
export function createWorker({ id, slots, queueMs }: WorkerOptions): Worker {
  const pool = new SlotPool(slots, queueMs);
  const counts = { served: 0, refused: 0, invalid: 0, abandoned: 0 };
  let ready = true;

  const reply = (res: ServerResponse, status: number, body: object): void => {
    res.writeHead(status, { "content-type": "application/json", "x-worker": id });
    res.end(JSON.stringify(body));
  };

  const metrics = (): string =>
    [
      "# HELP worker_slots Slots this worker has.",
      "# TYPE worker_slots gauge",
      `worker_slots ${pool.slots}`,
      "# HELP worker_slots_in_use Slots holding a job now.",
      "# TYPE worker_slots_in_use gauge",
      `worker_slots_in_use ${pool.inUse}`,
      "# HELP worker_queued Requests waiting for a slot now.",
      "# TYPE worker_queued gauge",
      `worker_queued ${pool.queued}`,
      "# HELP worker_requests_total Finished requests by outcome.",
      "# TYPE worker_requests_total counter",
      ...Object.entries(counts).map(([outcome, n]) => `worker_requests_total{outcome="${outcome}"} ${n}`),
      "",
    ].join("\n");

  const work = async (query: URLSearchParams, res: ServerResponse): Promise<void> => {
    const raw = query.get("ms") ?? "";
    const ms = Number(raw);
    if (!/^\d+$/.test(raw) || ms < 1 || ms > MAX_JOB_MS) {
      counts.invalid += 1;
      return reply(res, 400, { error: `ms must be a whole number from 1 to ${MAX_JOB_MS}` });
    }

    const gone = new AbortController();
    res.once("close", () => gone.abort());
    const lease = await pool.acquire(gone.signal);
    if (lease === null) {
      if (gone.signal.aborted) {
        counts.abandoned += 1;
        return;
      }
      counts.refused += 1;
      return reply(res, 429, { error: "no free slot" });
    }
    try {
      // The job runs to the end even if the caller leaves, as a real render would.
      await sleep(ms);
    } finally {
      lease.release();
    }
    counts.served += 1;
    reply(res, 200, { waitMs: Math.round(lease.waitMs) });
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://worker");
    req.resume();
    if (url.pathname === "/work" && req.method === "POST") {
      work(url.searchParams, res).catch((error: unknown) => {
        console.error("request failed", error);
        if (!res.headersSent) reply(res, 500, { error: "internal error" });
      });
    } else if (url.pathname === "/healthz") {
      reply(res, 200, { ok: true });
    } else if (url.pathname === "/readyz") {
      reply(res, ready ? 200 : 503, { ready });
    } else if (url.pathname === "/metrics") {
      res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
      res.end(metrics());
    } else {
      reply(res, 404, { error: "not found" });
    }
  });
  // Longer than any pause between requests, so a reused connection is not closed mid-send.
  server.keepAliveTimeout = 75_000;

  return { server, pool, drain: () => void (ready = false) };
}
