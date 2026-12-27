import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { createWorker } from "./server.ts";

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number, got "${raw}"`);
  return value;
}

const port = numberFromEnv("PORT", 8080);
const drainMs = numberFromEnv("DRAIN_MS", 5000);
const worker = createWorker({
  id: hostname(),
  slots: numberFromEnv("SLOTS", 4),
  queueMs: numberFromEnv("QUEUE_MS", 0),
});

worker.server.listen(port, () => {
  console.log(`worker on :${port}, ${worker.pool.slots} slots, queue ${worker.pool.queueMs} ms`);
});

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  worker.drain();
  // Routing takes a moment to notice, so keep accepting work before closing.
  await sleep(drainMs);
  worker.server.close(() => process.exit(0));
  worker.server.closeIdleConnections();
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
