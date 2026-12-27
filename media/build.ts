import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mean } from "../shared/stats.ts";
import { renderBars, type Bar } from "./bars.ts";
import { renderAfter, renderBefore, renderStory } from "./story.ts";

/** Rebuilds every picture in the README: npm run media */
const here = (name: string): URL => new URL(name, import.meta.url);

interface Results {
  results: { approach: string; load: number; summary: { refusedShare: number } }[];
}
const RUNS = ["cluster-smoke-2026-12-27", "cluster-smoke-2026-12-27-second"].map(
  (dir) => JSON.parse(readFileSync(here(`../results/${dir}/summary.json`), "utf8")) as Results,
);
const measured = (approach: string): number =>
  100 * mean(RUNS.flatMap((r) => r.results).filter((r) => r.approach === approach && r.load === 0.7).map((r) => r.summary.refusedShare));

const bars: Bar[] = [
  { name: "Pick a pod at random", detail: "the Kubernetes default", refused: measured("A") },
  { name: "8 proxies, counting separately", detail: "Envoy, least request", refused: measured("B8") },
  { name: "1 proxy", detail: "Envoy, least request", refused: measured("B1") },
  { name: "One shared counter", detail: "HAProxy, waits up to 2 seconds", refused: measured("D"), highlight: true },
];

writeFileSync(here("before.svg"), renderBefore());
writeFileSync(here("after.svg"), renderAfter());
writeFileSync(here("results.svg"), renderBars(bars, "Refused, out of every 100 requests", "Lower is better. 12 pods with 70% of their slots needed. Same requests for everyone."));
console.log(await renderStory(fileURLToPath(here("story.gif"))));
