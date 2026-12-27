import assert from "node:assert/strict";
import { test } from "node:test";
import { arrivalsPerSecond, createJobs, DEFAULTS } from "../shared/jobs.ts";
import { mean, quantile } from "../shared/stats.ts";

const workload = { ...DEFAULTS, load: 0.7, durationMs: 3_600_000, seed: 7 };

test("the same seed gives the same jobs, another seed does not", () => {
  const short = { ...workload, durationMs: 60_000 };
  assert.deepEqual(createJobs(short), createJobs(short));
  assert.notDeepEqual(createJobs(short), createJobs({ ...short, seed: 8 }));
});

test("70% of 48 slots at 1.5 s per job is 22.4 requests a second", () => {
  assert.ok(Math.abs(arrivalsPerSecond(workload) - 22.4) < 1e-9);
});

test("jobs have the requested rate, average length and cap", () => {
  const jobs = createJobs(workload);
  assert.ok(Math.abs(jobs.length / 3600 - 22.4) < 0.4, `rate was ${jobs.length / 3600}`);
  assert.ok(Math.abs(mean(jobs.map((j) => j.ms)) - 1500) < 25);
  assert.equal(Math.max(...jobs.slice(0, 50_000).map((j) => j.ms)), 8000);
});

test("arrivals are random, not evenly spaced", () => {
  const jobs = createJobs(workload);
  const gaps = jobs.slice(1).map((job, i) => job.at - jobs[i]!.at);
  const average = mean(gaps);
  const spread = Math.sqrt(mean(gaps.map((g) => (g - average) ** 2)));
  // For Poisson arrivals the standard deviation equals the mean. Even spacing would give 0.
  assert.ok(Math.abs(spread / average - 1) < 0.03, `ratio was ${spread / average}`);
});

test("quantile uses the nearest rank", () => {
  assert.equal(quantile([], 0.5), 0);
  assert.equal(quantile([3, 1, 2], 0.5), 2);
  assert.equal(quantile([1, 2, 3, 4], 1), 4);
  const thousand = Array.from({ length: 1000 }, (_, i) => i + 1);
  assert.equal(quantile(thousand, (1 - 0.99) / 2), 5);
});
