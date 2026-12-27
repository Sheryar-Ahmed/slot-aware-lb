import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { percent } from "../shared/stats.ts";
import { APPROACHES, type ApproachId } from "../simulator/approaches.ts";
import { renderChart } from "./chart.ts";
import { testHypotheses, toCells, type Run } from "./evaluate.ts";

/**
 * Turns the JSON files of a full benchmark into a report and a chart.
 *   node load/report.ts <folder with JSON files> <output folder>
 */
interface Shard {
  settings: { durationMs: number; warmupMs: number; pods: number; slots: number; node: string; cpu?: string; cpuCount?: number };
  results: Run[];
}

const SEEDS = [1, 2, 3, 4, 5];
const LOADS = [0.5, 0.7, 0.85, 1.1];
const IDS = Object.keys(APPROACHES) as ApproachId[];

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("usage: node load/report.ts <input folder> <output folder>");

const shards = readdirSync(input)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(input, name), "utf8")) as Shard);
if (shards.length === 0) throw new Error(`no JSON files in ${input}`);

const timing = new Set(shards.map((s) => `${s.settings.durationMs}/${s.settings.warmupMs}`));
if (timing.size > 1) throw new Error("the files mix runs of different lengths");
const { durationMs, warmupMs, pods, slots } = shards[0]!.settings;

const keyOf = (r: { approach: string; load: number; seed: number }): string => `${r.approach}/${r.load}/${r.seed}`;
const runs = shards
  .flatMap((s) => s.results)
  .sort((a, b) => IDS.indexOf(a.approach) - IDS.indexOf(b.approach) || a.load - b.load || a.seed - b.seed);
const keys = runs.map(keyOf);
if (new Set(keys).size !== keys.length) throw new Error("the same run appears twice");

const planned = IDS.flatMap((approach) => LOADS.flatMap((load) => SEEDS.map((seed) => ({ approach, load, seed }))));
const missing = planned.filter((p) => !keys.includes(keyOf(p)));
const discarded = runs.filter((r) => r.invalid.length > 0);
const surprises = runs.filter((r) => r.invalid.length === 0 && !r.withinRange);
const overfilled = runs.filter((r) => (r.approach === "C" || r.approach === "D") && r.summary.refusedByWorker > 0);
const cells = toCells(runs, IDS, LOADS);
const hypotheses = testHypotheses(runs, SEEDS);

const table = (header: string[], rows: string[][]): string =>
  [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
const byLoad = (show: (cell: (typeof cells)[number]) => string): string =>
  table(
    ["Approach", ...LOADS.map((l) => `${percent(l, 0)} load`)],
    IDS.map((id) => [
      `${id}. ${APPROACHES[id].label}`,
      ...LOADS.map((l) => {
        const cell = cells.find((c) => c.approach === id && c.load === l);
        return cell ? show(cell) : "no valid run";
      }),
    ]),
  );
const name = (r: { approach: string; load: number; seed: number }): string => `${r.approach} at ${percent(r.load, 0)}, seed ${r.seed}`;
const bullets = (items: string[]): string => (items.length === 0 ? "None." : items.map((i) => `- ${i}`).join("\n"));
const machines = [...new Set(shards.map((s) => `${s.settings.cpuCount ?? "?"} x ${s.settings.cpu ?? "unknown CPU"}`))].sort();
const peak = Math.max(...runs.map((r) => r.cpu.peak10s));

const report = `# Full benchmark

${runs.length} of ${planned.length} planned runs finished, ${discarded.length} were discarded. ${pods} pods with ${slots} slots each. ${warmupMs / 1000} s of warm-up, then ${(durationMs - warmupMs) / 1000} s measured. The rules come from the method, which was published before these runs.

![Refused requests by load and approach](chart.svg)

## Hypotheses

${table(["#", "Claim", "Supported if", "Verdict"], hypotheses.map((h) => [h.id, h.claim, h.rule, `**${h.verdict}**`]))}

${hypotheses.map((h) => `- ${h.id}: ${h.detail.join("; ")}`).join("\n")}

## Refused requests

Mean of the valid runs, with the lowest and highest run in brackets.

${byLoad((c) => `${percent(c.refusedMean)} (${percent(Math.min(...c.refused))} to ${percent(Math.max(...c.refused))})`)}

Predicted by the simulator for the same jobs:

${byLoad((c) => percent(c.predictedMean))}

## Time for served requests

p50 / p99 in seconds, mean of the valid runs. Refused requests are not included, so read this together with the table above.

${byLoad((c) => `${(c.totalP50Ms / 1000).toFixed(2)} / ${(c.totalP99Ms / 1000).toFixed(2)}`)}

Time added on top of the job itself, p99 in seconds. This is mostly queueing.

${byLoad((c) => (c.addedP99Ms / 1000).toFixed(2))}

## Discarded runs

${bullets(discarded.map((r) => `${name(r)}: ${r.invalid.join("; ")}`))}

## Missing runs

${bullets(missing.map(name))}

## Runs outside the simulator's range

These count. The simulator was wrong about them, or the system did something it does not model.

${bullets(surprises.map((r) => `${name(r)}: measured ${percent(r.summary.refusedShare)}, expected ${percent(r.predicted.range[0])} to ${percent(r.predicted.range[1])}`))}

## Runs where HAProxy overfilled a pod

${bullets(overfilled.map((r) => `${name(r)}: ${r.summary.refusedByWorker} requests`))}

## Machines

Busiest 10 seconds of any run: ${percent(peak, 0)} CPU.

${bullets(machines)}
`;

mkdirSync(output, { recursive: true });
writeFileSync(join(output, "report.md"), report);
writeFileSync(
  join(output, "chart.svg"),
  renderChart(cells, `${pods} pods x ${slots} slots on Kubernetes. Lines are means, small dots are single runs.`),
);
writeFileSync(join(output, "runs.json"), `${JSON.stringify({ settings: shards.map((s) => s.settings), runs }, null, 1)}\n`);
console.log(report);
