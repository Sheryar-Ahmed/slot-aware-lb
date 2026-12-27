import type { AddressInfo } from "node:net";
import { createWorker, type Worker } from "../worker/server.ts";
import type { WorkerTotals } from "./runner.ts";

/**
 * Local runs only. Hosts many workers in one process, each with its own port
 * and slots, because a laptop has no room for one container per worker.
 */
interface StartMessage {
  fleets: { pods: number; slots: number; queueMs: number }[];
}

export type HostMessage = { kind: "ready"; ports: number[][] } | { kind: "totals"; fleets: WorkerTotals[] };

const send = (message: HostMessage): void => void process.send?.(message);
let fleets: Worker[][] = [];

process.on("message", (message: StartMessage | "totals") => {
  if (message === "totals") {
    void reportTotals();
    return;
  }
  void startAll(message);
});
process.on("disconnect", () => process.exit(0));

async function startAll({ fleets: wanted }: StartMessage): Promise<void> {
  fleets = wanted.map(({ pods, slots, queueMs }) =>
    Array.from({ length: pods }, (_, pod) => createWorker({ id: `pod-${pod}`, slots, queueMs })),
  );
  const ports = await Promise.all(
    fleets.map((fleet) =>
      Promise.all(
        fleet.map(
          ({ server }) =>
            new Promise<number>((resolve, reject) => {
              server.once("error", reject);
              server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
            }),
        ),
      ),
    ),
  );
  portsByFleet = ports;
  send({ kind: "ready", ports });
}

let portsByFleet: number[][] = [];

/** Read the public metrics endpoint, so the check covers it as well. */
async function reportTotals(): Promise<void> {
  const totals = await Promise.all(
    portsByFleet.map(async (ports) => {
      const pages = await Promise.all(
        ports.map(async (port) => (await fetch(`http://127.0.0.1:${port}/metrics`)).text()),
      );
      const sum = (outcome: string): number =>
        pages.reduce((n, page) => n + Number(new RegExp(`outcome="${outcome}"} (\\d+)`).exec(page)?.[1] ?? NaN), 0);
      return { served: sum("served"), refused: sum("refused") };
    }),
  );
  send({ kind: "totals", fleets: totals });
}
