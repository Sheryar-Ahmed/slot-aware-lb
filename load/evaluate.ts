import { mean } from "../shared/stats.ts";
import type { ApproachId } from "../simulator/approaches.ts";
import type { CpuUse } from "./cpu.ts";
import type { Prediction } from "./predict.ts";
import type { Summary } from "./runner.ts";

/** One run, as printed by load/cluster.ts. */
export interface Run {
  approach: ApproachId;
  load: number;
  seed: number;
  summary: Summary;
  cpu: CpuUse;
  floor: number;
  predicted: Prediction;
  withinRange: boolean;
  invalid: string[];
}

export type Verdict = "Supported" | "Not supported" | "Undecided";

export interface HypothesisResult {
  id: string;
  claim: string;
  rule: string;
  verdict: Verdict;
  /** What was found for each seed. */
  detail: string[];
}

interface Hypothesis {
  id: string;
  claim: string;
  rule: string;
  load: number;
  pair: readonly [ApproachId, ApproachId];
  /** Null when this seed cannot decide anything. */
  check(first: Summary, second: Summary): { ok: boolean | null; found: string };
}

const points = (share: number): string => `${(share * 100).toFixed(2)}%`;

function reducedBy80(first: Summary, second: Summary): { ok: boolean | null; found: string } {
  const found = `${points(first.refusedShare)} to ${points(second.refusedShare)}`;
  if (first.refusedShare === 0) return { ok: null, found: `${found}, nothing to reduce` };
  return { ok: second.refusedShare <= 0.2 * first.refusedShare, found };
}

/** The rules in docs/method.md, written before the first full run. */
const HYPOTHESES: readonly Hypothesis[] = [
  {
    id: "H1",
    claim: "Slot-aware routing alone cuts refusals",
    rule: "At 70%, C is at least 80% below A in every seed",
    load: 0.7,
    pair: ["A", "C"],
    check: reducedBy80,
  },
  {
    id: "H2",
    claim: "The shared queue adds to that",
    rule: "At 85%, D is at least 80% below C in every seed",
    load: 0.85,
    pair: ["C", "D"],
    check: reducedBy80,
  },
  {
    id: "H3",
    claim: "The cost of the queue is acceptable",
    rule: "At 85%, D adds under 1 s to p99 compared with C, in every seed",
    load: 0.85,
    pair: ["C", "D"],
    check: (c, d) => {
      const extra = d.totalP99Ms - c.totalP99Ms;
      return { ok: extra < 1000, found: `${extra >= 0 ? "+" : ""}${extra.toFixed(0)} ms (p99 of added time alone: ${c.addedP99Ms.toFixed(0)} to ${d.addedP99Ms.toFixed(0)} ms)` };
    },
  },
  {
    id: "H4",
    claim: "Least request weakens with more proxies",
    rule: "At 70%, B8 refuses at least twice as much as B1 in every seed",
    load: 0.7,
    pair: ["B1", "B8"],
    check: (one, eight) => ({
      ok: eight.refusedShare > 0 && eight.refusedShare >= 2 * one.refusedShare,
      found: `${points(one.refusedShare)} to ${points(eight.refusedShare)}`,
    }),
  },
  {
    id: "H5",
    claim: "Routing beats queueing alone",
    rule: "At 70%, C refuses less than E in every seed",
    load: 0.7,
    pair: ["C", "E"],
    check: (c, e) => ({
      ok: c.refusedShare < e.refusedShare,
      found: `C ${points(c.refusedShare)}, E ${points(e.refusedShare)}`,
    }),
  },
];

/** One counterexample is enough to reject. Missing or discarded runs can only leave a claim undecided. */
export function testHypotheses(runs: readonly Run[], seeds: readonly number[]): HypothesisResult[] {
  return HYPOTHESES.map(({ id, claim, rule, load, pair, check }) => {
    const outcomes = seeds.map((seed) => {
      const [first, second] = pair.map((approach) =>
        runs.find((r) => r.approach === approach && r.load === load && r.seed === seed && r.invalid.length === 0),
      );
      if (!first || !second) return { ok: null, found: `seed ${seed}: run missing or discarded` };
      const { ok, found } = check(first.summary, second.summary);
      return { ok, found: `seed ${seed}: ${found}` };
    });
    const verdict: Verdict = outcomes.some((o) => o.ok === false)
      ? "Not supported"
      : outcomes.length > 0 && outcomes.every((o) => o.ok === true)
        ? "Supported"
        : "Undecided";
    return { id, claim, rule, verdict, detail: outcomes.map((o) => o.found) };
  });
}

export interface Cell {
  approach: ApproachId;
  load: number;
  /** Refused share of each valid run. */
  refused: number[];
  refusedMean: number;
  predictedMean: number;
  totalP50Ms: number;
  totalP99Ms: number;
  addedP99Ms: number;
}

/** Valid runs only, averaged over seeds. Each run counts once. */
export function toCells(runs: readonly Run[], approaches: readonly ApproachId[], loads: readonly number[]): Cell[] {
  return approaches.flatMap((approach) =>
    loads.flatMap((load) => {
      const valid = runs.filter((r) => r.approach === approach && r.load === load && r.invalid.length === 0);
      if (valid.length === 0) return [];
      const average = (pick: (r: Run) => number): number => mean(valid.map(pick));
      return {
        approach,
        load,
        refused: valid.map((r) => r.summary.refusedShare),
        refusedMean: average((r) => r.summary.refusedShare),
        predictedMean: average((r) => r.predicted.mean),
        totalP50Ms: average((r) => r.summary.totalP50Ms),
        totalP99Ms: average((r) => r.summary.totalP99Ms),
        addedP99Ms: average((r) => r.summary.addedP99Ms),
      };
    }),
  );
}
