import type { Approach } from "./sim.ts";

/** Queue limit used by every approach that has one. */
export const QUEUE_MS = 2000;

/** The IDs match docs/method.md. */
export const APPROACHES = {
  A: {
    label: "Random pod, no queue",
    routing: { kind: "random" },
    queue: { kind: "none" },
  },
  B1: {
    label: "Least request, 1 proxy",
    routing: { kind: "least-request", proxies: 1, choices: 2 },
    queue: { kind: "none" },
  },
  B8: {
    label: "Least request, 8 proxies",
    routing: { kind: "least-request", proxies: 8, choices: 2 },
    queue: { kind: "none" },
  },
  C: {
    label: "Slot-aware, no queue",
    routing: { kind: "slot-aware" },
    queue: { kind: "none" },
  },
  D: {
    label: "Slot-aware, 2 s shared queue",
    routing: { kind: "slot-aware" },
    queue: { kind: "shared", waitMs: QUEUE_MS },
  },
  E: {
    label: "Random pod, 2 s queue in each pod",
    routing: { kind: "random" },
    queue: { kind: "per-pod", waitMs: QUEUE_MS },
  },
} as const satisfies Record<string, Approach & { label: string }>;

export type ApproachId = keyof typeof APPROACHES;
