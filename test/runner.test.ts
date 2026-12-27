import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { invalidReasons, replay, summarise, type RequestRecord } from "../load/runner.ts";

const record = (over: Partial<RequestRecord>): RequestRecord => ({
  id: 0, due: 0, sent: 0, finished: 100, ms: 100, status: 200, worker: "w", waitMs: 0, ...over,
});

test("refusals count as missed capacity only while a slot was free", () => {
  const records = [
    record({ id: 0, finished: 100, ms: 100 }),
    record({ id: 1, due: 10, finished: 200, ms: 190 }),
    record({ id: 2, due: 50, finished: 51, status: 429 }), // both slots busy
    record({ id: 3, due: 150, finished: 151, status: 429 }), // one slot free
  ];
  const summary = summarise(records, 2, 0);
  assert.equal(summary.refusedShare, 0.5);
  assert.equal(summary.missedCapacityShare, 0.5);
});

test("warm-up requests are left out of the counts", () => {
  const summary = summarise([record({ due: 5, status: 429 }), record({ due: 20 })], 1, 10);
  assert.equal(summary.requests, 1);
  assert.equal(summary.refusedShare, 0);
});

test("proxy refusals, worker refusals and errors stay separate", () => {
  const summary = summarise([429, 503, 0, 500, 200].map((status, id) => record({ id, status })), 4, 0);
  assert.deepEqual([summary.refusedByWorker, summary.refusedByProxy, summary.errors], [1, 1, 2]);
});

test("a run is thrown away for late sends, errors or totals that disagree", () => {
  const good = [record({}), record({ id: 1, status: 429 })];
  const check = (records: RequestRecord[], served: number): string[] =>
    invalidReasons(records, summarise(records, 4, 0), { served, refused: 1 });
  assert.deepEqual(check(good, 1), []);
  assert.equal(check(good, 0).length, 1);
  assert.equal(check([record({ sent: 500 }), record({ id: 1, status: 429 })], 1).length, 1);
  assert.equal(check([...good, record({ id: 2, status: 0 })], 1).length, 1);
});

test("unexpected proxy errors and unused workers also discard a run", () => {
  const records = [record({}), record({ id: 1, status: 503, worker: "" })];
  const summary = summarise(records, 4, 0);
  const check = (expected: object): string[] => invalidReasons(records, summary, { served: 1, refused: 0 }, expected);
  assert.deepEqual(check({ workers: 1, proxyRefuses: true }), []);
  assert.equal(check({ workers: 1, proxyRefuses: false }).length, 1);
  assert.equal(check({ workers: 2, proxyRefuses: true }).length, 1);
});

test("load keeps its pace when the server is slow", async () => {
  const server = createServer((_req, res) => void setTimeout(() => res.end("{}"), 400));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const jobs = Array.from({ length: 5 }, (_, id) => ({ id, at: id * 20, ms: 1 }));
  const records = await replay(jobs, () => url, false);
  server.close();
  assert.ok(records.every((r) => r.status === 200));
  assert.ok(Math.max(...records.map((r) => r.sent)) < 300, "all five must be sent before the first answer");
});
