import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createWorker } from "../worker/server.ts";
import { SlotPool } from "../worker/slots.ts";

test("a full pool refuses at once when there is no queue", async () => {
  const pool = new SlotPool(2);
  const first = await pool.acquire();
  await pool.acquire();
  assert.equal(await pool.acquire(), null);
  first!.release();
  assert.ok(await pool.acquire());
});

test("releasing twice frees only one slot", async () => {
  const pool = new SlotPool(2);
  const lease = await pool.acquire();
  await pool.acquire();
  lease!.release();
  lease!.release();
  assert.equal(pool.inUse, 1);
});

test("waiters are served in order and never exceed the slots", async () => {
  const pool = new SlotPool(1, 1000);
  const holder = await pool.acquire();
  const order: number[] = [];
  const waits = [1, 2, 3].map(async (n) => {
    const lease = await pool.acquire();
    order.push(n);
    assert.equal(pool.inUse, 1);
    lease!.release();
  });
  assert.equal(pool.queued, 3);
  holder!.release();
  await Promise.all(waits);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(pool.inUse, 0);
});

test("a waiter gives up after the limit and leaves no trace", async () => {
  const pool = new SlotPool(1, 30);
  const holder = await pool.acquire();
  assert.equal(await pool.acquire(), null);
  assert.equal(pool.queued, 0);
  holder!.release();
  assert.equal(pool.inUse, 0);
});

test("a caller that leaves the queue does not take a slot later", async () => {
  const pool = new SlotPool(1, 1000);
  const holder = await pool.acquire();
  const caller = new AbortController();
  const waiting = pool.acquire(caller.signal);
  caller.abort();
  assert.equal(await waiting, null);
  holder!.release();
  assert.equal(pool.inUse, 0);
});

test("bad settings are rejected", () => {
  assert.throws(() => new SlotPool(0));
  assert.throws(() => new SlotPool(1.5));
  assert.throws(() => new SlotPool(1, -1));
});

async function serve(t: TestContext, options = { id: "w1", slots: 4, queueMs: 0 }) {
  const worker = createWorker(options);
  worker.server.listen(0, "127.0.0.1");
  await once(worker.server, "listening");
  t.after(() => {
    worker.server.closeAllConnections();
    worker.server.close();
  });
  const base = `http://127.0.0.1:${(worker.server.address() as AddressInfo).port}`;
  return { worker, base, post: (ms: string, init: RequestInit = {}) => fetch(`${base}/work?ms=${ms}`, { method: "POST", ...init }) };
}

test("four slots serve four requests and refuse the fifth", async (t) => {
  const { post, base } = await serve(t);
  const statuses = (await Promise.all(Array.from({ length: 5 }, () => post("200")))).map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 200, 200, 200, 429]);
  const metrics = await (await fetch(`${base}/metrics`)).text();
  assert.match(metrics, /outcome="served"} 4\n/);
  assert.match(metrics, /outcome="refused"} 1\n/);
  assert.match(metrics, /worker_slots_in_use 0\n/);
});

test("with a queue the fifth request waits and is served", async (t) => {
  const { post } = await serve(t, { id: "w1", slots: 1, queueMs: 2000 });
  const [first, second] = [post("150"), sleep(30).then(() => post("10"))];
  assert.equal((await first).status, 200);
  const response = await second;
  assert.equal(response.status, 200);
  assert.ok(((await response.json()) as { waitMs: number }).waitMs >= 60);
});

test("a queued caller that disconnects is dropped, not served", async (t) => {
  const { post, worker, base } = await serve(t, { id: "w1", slots: 1, queueMs: 5000 });
  const first = post("250");
  await sleep(40);
  const caller = new AbortController();
  const second = post("10", { signal: caller.signal }).catch(() => "gone");
  await sleep(40);
  assert.equal(worker.pool.queued, 1);
  caller.abort();
  assert.equal(await second, "gone");
  await first;
  assert.equal(worker.pool.queued, 0);
  assert.match(await (await fetch(`${base}/metrics`)).text(), /outcome="abandoned"} 1\n/);
});

test("invalid job lengths get a 400 and hold no slot", async (t) => {
  const { post, worker } = await serve(t);
  for (const ms of ["", "0", "-5", "1.5", "abc", "60001", "1e3"]) assert.equal((await post(ms)).status, 400, ms);
  assert.equal(worker.pool.inUse, 0);
});

test("draining fails readiness but not health or work", async (t) => {
  const { worker, base, post } = await serve(t);
  assert.equal((await fetch(`${base}/readyz`)).status, 200);
  worker.drain();
  assert.equal((await fetch(`${base}/readyz`)).status, 503);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await post("5")).status, 200);
});
