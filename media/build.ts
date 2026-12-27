import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mean } from "../shared/stats.ts";
import { renderBars, renderBlindProxies, renderHowItWorks, type Bar } from "./diagrams.ts";
import { renderHero } from "./hero.ts";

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
  { name: "Random pod", detail: "Kubernetes default", refused: measured("A") },
  { name: "Least busy pod, 8 proxies", detail: "Envoy, compares 2 random pods", refused: measured("B8") },
  { name: "Least busy pod, 1 proxy", detail: "Envoy, compares 2 random pods", refused: measured("B1") },
  { name: "Random pod + wait inside it", detail: "2 second queue in every pod", refused: measured("E") },
  { name: "Pod with room", detail: "HAProxy, no waiting", refused: measured("C") },
  { name: "Pod with room + short wait", detail: "HAProxy, one shared 2 second queue", refused: measured("D"), highlight: true },
];

writeFileSync(here("how-it-works.svg"), renderHowItWorks());
writeFileSync(here("blind-proxies.svg"), renderBlindProxies());
writeFileSync(here("results.svg"), renderBars(bars, "Requests refused at 70% load", "Measured on Kubernetes with Envoy and HAProxy. Mean of 2 runs, same 1,344 requests each time."));
console.log(await renderHero(fileURLToPath(here("hero.gif"))));
