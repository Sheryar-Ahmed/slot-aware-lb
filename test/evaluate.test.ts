import assert from "node:assert/strict";
import { test } from "node:test";
import { spreadLabels, renderChart } from "../load/chart.ts";
import { peakWindow } from "../load/cpu.ts";
import { testHypotheses, toCells, type Run, type Verdict } from "../load/evaluate.ts";
import { invalidReasons, refusalFloor, summarise, type RequestRecord } from "../load/runner.ts";
import type { ApproachId } from "../simulator/approaches.ts";

const SEEDS = [1, 2, 3, 4, 5];
const REFUSED: Record<ApproachId, number> = { A: 0.18, B1: 0.05, B8: 0.15, C: 0.02, D: 0.001, E: 0.03 };

function run(approach: ApproachId, load: number, seed: number, refusedShare = REFUSED[approach], totalP99Ms = 7500): Run {
  const summary = { ...summarise([], 48, 0), refusedShare, totalP99Ms };
  return { approach, load, seed, summary, cpu: { mean: 0, peak10s: 0 }, floor: 0, predicted: { mean: 0, range: [0, 0] }, withinRange: true, invalid: [] };
}
const complete = (): Run[] =>
  (Object.keys(REFUSED) as ApproachId[]).flatMap((id) => [0.7, 0.85].flatMap((load) => SEEDS.map((seed) => run(id, load, seed))));
const verdicts = (runs: Run[]): Record<string, Verdict> =>
  Object.fromEntries(testHypotheses(runs, SEEDS).map((h) => [h.id, h.verdict]));
const replace = (change: Run): Run[] =>
  complete().map((r) => (r.approach === change.approach && r.load === change.load && r.seed === change.seed ? change : r));

test("all claims are supported when every seed agrees", () => {
  assert.deepEqual(new Set(Object.values(verdicts(complete()))), new Set(["Supported"]));
});

test("one bad seed is enough to reject a claim", () => {
  assert.equal(verdicts(replace(run("C", 0.7, 3, 0.05))).H1, "Not supported");
  assert.equal(verdicts(replace(run("D", 0.85, 3, 0.005))).H2, "Not supported");
  assert.equal(verdicts(replace(run("D", 0.85, 3, 0, 8500))).H3, "Not supported");
  assert.equal(verdicts(replace(run("B8", 0.7, 3, 0.09))).H4, "Not supported");
  assert.equal(verdicts(replace(run("E", 0.7, 3, 0.02))).H5, "Not supported");
});

test("a missing or discarded run leaves a claim undecided, never supported", () => {
  assert.equal(verdicts(complete().filter((r) => !(r.approach === "C" && r.load === 0.7 && r.seed === 2))).H1, "Undecided");
  assert.equal(verdicts(replace({ ...run("C", 0.7, 2), invalid: ["CPU"] })).H1, "Undecided");
  assert.equal(verdicts([]).H1, "Undecided");
  assert.equal(verdicts(replace(run("C", 0.85, 2, 0))).H2, "Undecided", "0% cannot be reduced");
});

test("discarded runs are left out of the averages", () => {
  const runs = [run("A", 0.7, 1, 0.1), run("A", 0.7, 2, 0.2), { ...run("A", 0.7, 3, 0.9), invalid: ["CPU"] }];
  const [cell] = toCells(runs, ["A"], [0.7, 0.85]);
  assert.ok(Math.abs(cell!.refusedMean - 0.15) < 1e-12);
  assert.equal(cell!.refused.length, 2);
});

test("the CPU peak is the busiest stretch, not the average", () => {
  assert.equal(peakWindow([], 10), 0);
  assert.equal(peakWindow([0.5], 10), 0.5);
  assert.equal(peakWindow([0, 0, 1, 1, 0, 0], 2), 1);
});

test("a busy machine or an impossible result discards a run", () => {
  const record: RequestRecord = { id: 0, due: 0, sent: 0, finished: 10, ms: 10, status: 200, worker: "w", waitMs: 0 };
  const check = (expected: object): number => invalidReasons([record], summarise([record], 4, 0), { served: 1, refused: 0 }, expected).length;
  assert.equal(check({ cpuPeak: 0.8, floor: 0.02 }), 0);
  assert.equal(check({ cpuPeak: 0.81 }), 1);
  assert.equal(check({ floor: 0.09 }), 1);
});

test("the minimum refusal share follows from the work offered", () => {
  const jobs = [{ id: 0, at: 0, ms: 9999 }, { id: 1, at: 10, ms: 110 }, { id: 2, at: 20, ms: 90 }];
  assert.equal(refusalFloor(jobs, 1, 10, 110), 0.5);
  assert.equal(refusalFloor(jobs, 4, 10, 110), 0);
});

test("chart labels never overlap and stay inside", () => {
  const placed = spreadLabels([100, 101, 102, 300, 439, 440], 20, 80, 440);
  const sorted = [...placed].sort((a, b) => a - b);
  assert.deepEqual(placed, sorted, "order is kept");
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i]! - sorted[i - 1]! >= 20 - 1e-9);
  assert.ok(sorted[0]! >= 80 && sorted.at(-1)! <= 440);
});

test("the chart has one line per approach and one dot per run", () => {
  const svg = renderChart(toCells(complete(), Object.keys(REFUSED) as ApproachId[], [0.7, 0.85]), "note");
  assert.equal(svg.match(/stroke-width="2" stroke-linejoin/g)?.length, 6);
  assert.equal(svg.match(/r="2.5"/g)?.length, 60);
});
