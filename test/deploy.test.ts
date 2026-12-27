import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULTS } from "../shared/jobs.ts";
import { QUEUE_MS } from "../simulator/approaches.ts";

/** The simulator and the cluster must describe the same system. */
const read = (name: string): string =>
  readFileSync(new URL(`../deploy/${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((m) => m[1]!);

test("worker replicas, slots and queue match the simulator", () => {
  const workers = read("workers.yaml");
  assert.deepEqual(all(workers, /replicas: (\d+)/g), [String(DEFAULTS.pods), String(DEFAULTS.pods)]);
  assert.deepEqual(all(workers, /SLOTS, value: "(\d+)"/g), [String(DEFAULTS.slots), String(DEFAULTS.slots)]);
  assert.deepEqual(all(workers, /QUEUE_MS, value: "(\d+)"/g), ["0", String(QUEUE_MS)]);
});

test("HAProxy knows the same number of workers and slots", () => {
  for (const name of ["haproxy-queue.cfg", "haproxy-no-queue.cfg"]) {
    const config = read(name);
    assert.deepEqual(all(config, /server-template worker (\d+)/g), [String(DEFAULTS.pods)]);
    assert.deepEqual(all(config, /default-server .*maxconn (\d+)/g), [String(DEFAULTS.slots)]);
    assert.deepEqual(all(config, /nbsrv\(workers\) lt (\d+)/g), [String(DEFAULTS.pods)]);
  }
  assert.deepEqual(all(read("haproxy-queue.cfg"), /timeout queue (\d+)s/g), [String(QUEUE_MS / 1000)]);
});

test("C and D differ only in how they treat a full fleet", () => {
  const lines = (name: string): string[] =>
    read(name).split("\n").filter((line) => !line.trim().startsWith("#")).map((line) => line.replace(" maxqueue 1", ""));
  const [c, d] = [lines("haproxy-no-queue.cfg"), lines("haproxy-queue.cfg")];
  assert.deepEqual(c.filter((l) => !d.includes(l)).map((l) => l.trim()), [
    "http-request deny deny_status 503 if { be_conn_free(workers) lt 1 }",
    "timeout queue 1ms",
  ]);
  assert.deepEqual(d.filter((l) => !c.includes(l)).map((l) => l.trim()), ["timeout queue 2s"]);
});

test("the Envoy arms are 1 and 8 replicas of the same config", () => {
  assert.deepEqual(all(read("envoy.yaml"), /replicas: (\d+)/g), ["1", "8"]);
  assert.match(read("envoy-config.yaml"), /lb_policy: LEAST_REQUEST/);
});
