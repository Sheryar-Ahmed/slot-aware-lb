import assert from "node:assert/strict";
import { test } from "node:test";
import { erlangB, pooledRefusal, randomRoutingRefusal } from "../shared/erlang.ts";
import { createJobs, DEFAULTS, type Job } from "../shared/jobs.ts";
import { createRng } from "../shared/rng.ts";
import { APPROACHES, type ApproachId } from "../simulator/approaches.ts";
import { simulate } from "../simulator/sim.ts";

const fleet = { pods: DEFAULTS.pods, slots: DEFAULTS.slots };

function refusedShare(id: ApproachId, load: number, seed = 1): number {
  const jobs = createJobs({ ...DEFAULTS, load, durationMs: 4 * 3_600_000, seed });
  const outcomes = simulate(jobs, fleet, APPROACHES[id], createRng(seed));
  assert.equal(outcomes.length, jobs.length, "every job needs exactly one outcome");
  return outcomes.filter((o) => !o.served).length / outcomes.length;
}

function near(actual: number, expected: number, tolerance: number): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `got ${actual}, expected ${expected} +/- ${tolerance}`);
}

test("Erlang B matches published values", () => {
  near(erlangB(1, 1), 0.5, 1e-12);
  near(erlangB(2, 1), 0.2, 1e-12);
  near(erlangB(4, 2), 2 / 21, 1e-12);
});

for (const load of [0.5, 0.7, 0.85]) {
  test(`random routing matches theory at ${load * 100}% load`, () => {
    near(refusedShare("A", load), randomRoutingRefusal(fleet.slots, load), 0.005);
  });
  test(`slot-aware routing without a queue matches one shared pool at ${load * 100}% load`, () => {
    near(refusedShare("C", load), pooledRefusal(fleet.pods, fleet.slots, load), 0.004);
  });
}

test("no approach refuses less than arithmetic allows when overloaded", () => {
  for (const id of Object.keys(APPROACHES) as ApproachId[]) {
    assert.ok(refusedShare(id, 1.1) >= 1 - 1 / 1.1 - 0.01, id);
  }
});

test("least request gets worse when proxies do not share counts", () => {
  assert.ok(refusedShare("B8", 0.7) > 2 * refusedShare("B1", 0.7));
});

test("a proxy can draw the same pod twice, as Envoy does", () => {
  // Pod 0 is full. With two different pods to compare, the free one would always win.
  const fill = Array.from({ length: 2 }, (_, i) => job(i, i, 10_000));
  let refused = 0;
  for (let seed = 0; seed < 400; seed++) {
    const outcomes = simulate([...fill, job(2, 2, 10)], { pods: 2, slots: 2 }, APPROACHES.B1, createRng(seed));
    const first = outcomes.slice(0, 2);
    if (first.every((o) => o.pod === first[0]!.pod) && !outcomes[2]!.served) refused += 1;
  }
  assert.ok(refused > 0);
});

const job = (id: number, at: number, ms: number): Job => ({ id, at, ms });
const tiny = { pods: 1, slots: 1 };

test("a queued job starts when the slot frees, in arrival order", () => {
  const outcomes = simulate([job(0, 0, 100), job(1, 10, 100), job(2, 20, 100)], tiny, APPROACHES.E, createRng(1));
  assert.deepEqual(outcomes.map((o) => o.waitMs), [0, 90, 180]);
  assert.ok(outcomes.every((o) => o.served));
});

test("a queued job gives up after the limit, even if it is the last job", () => {
  for (const id of ["D", "E"] as const) {
    const outcomes = simulate([job(0, 0, 5000), job(1, 10, 100)], tiny, APPROACHES[id], createRng(1));
    assert.equal(outcomes[1]!.served, false);
    assert.equal(outcomes[1]!.waitMs, 2000);
  }
});

test("missed capacity marks refusals that another pod could have served", () => {
  const jobs = Array.from({ length: 6 }, (_, i) => job(i, i, 1000));
  const seen = new Set<boolean>();
  for (let seed = 0; seed < 50; seed++) {
    const outcomes = simulate(jobs, { pods: 3, slots: 1 }, APPROACHES.A, createRng(seed));
    for (const o of outcomes.filter((x) => !x.served)) {
      const busy = outcomes.filter((x) => x.served && x.job.id < o.job.id).length;
      assert.equal(o.missedCapacity, busy < 3);
      seen.add(o.missedCapacity);
    }
  }
  assert.equal(seen.size, 2, "the seeds must cover refusals with and without a free slot");
});
