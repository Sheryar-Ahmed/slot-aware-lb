# Milestone 1: what was checked

## Does the simulator tell the truth?

Two independent checks:

1. **Theory.** Without a queue, random routing (A) should match Erlang B for one 4-slot pod, and slot-aware routing (C) should match it for one 48-slot pod. Tests require agreement within 0.5 and 0.4 percentage points at 50%, 70% and 85% load.
2. **Real HTTP.** The local benchmark sends the same seeded jobs to real workers. The simulator repeats the exact routing of each run. All 18 runs were within 0.5 percentage points.

The first version of the second check compared each run with the range that chance would give 99% of the time. It passed once and flagged 1 of 18 runs the next time. The flagged run was a lucky draw: repeating its exact routing in the simulator explained it. With 18 runs, a 99% range raises a false alarm about one time in six, so the check now compares exact routing. All three result folders are kept.

## Predictions

Refused requests from the simulator: 12 pods, 4 slots each, jobs averaging 1.5 s.

| Approach | 50% load | 70% | 85% | 110% |
|---|---|---|---|---|
| A. Random pod, no queue | 9.50% | 18.44% | 24.98% | 34.71% |
| B1. Least request, 1 proxy | 0.53% | 5.57% | 12.58% | 25.15% |
| B8. Least request, 8 proxies | 6.61% | 15.18% | 22.03% | 32.53% |
| C. Slot-aware, no queue | 0.00% | 0.36% | 3.58% | 16.18% |
| D. Slot-aware, 2 s shared queue | 0.00% | 0.00% | 0.00% | 8.96% |
| E. Random pod, 2 s queue in each pod | 0.50% | 2.50% | 5.87% | 15.60% |

At 110% load, any approach must refuse about 9.1% over a long run, because the work does not fit. D shows slightly less because each run is finite.

Added on 2026-12-28: these are the original predictions. The full benchmark showed that B1 and B8 were slightly too low, and the simulator has been corrected since, so `npm run sim` now prints higher numbers for those two. See [milestone 3](milestone-3.md).

A and C also agree with the Erlang B formula from queueing theory, and the tests check this.

## Measured locally

Real workers over HTTP on one laptop, with the load runner picking a random worker:

| Approach | Load | Requests | Measured | Predicted |
|---|---|---|---|---|
| A | 50% | 7,136 | 8.53% | 8.58% |
| A | 70% | 9,952 | 17.78% | 17.83% |
| E | 70% | 9,952 | 2.09% | 2.07% |

Each row is 6 runs. Here the simulator repeats the exact jobs and routing of each run, so luck plays no part, and all 18 runs are within 0.5 percentage points of their prediction. Every refusal happened while another worker had a free slot.

Per-run numbers are in [results/local-2026-12-27T220850/summary.json](../results/local-2026-12-27T220850/summary.json).

## Questions still open at the start

| Question | Answer | Basis |
|---|---|---|
| Does kube-proxy balance connections or requests? | Connections. A pod is picked when a client connects | [Kubernetes docs](https://kubernetes.io/docs/reference/networking/virtual-ips/). Confirmed on a cluster in [milestone 2](milestone-2.md) |
| How is queueing turned off in HAProxy for C? | Refuse the request when `be_conn_free` is 0, before it can queue. `maxqueue` must be set too, otherwise `be_conn_free` returns -1 | [HAProxy manual](https://docs.haproxy.org/3.2/configuration.html). Works on a cluster in [milestone 2](milestone-2.md) |
| Do Envoy replicas share request counts? | Apparently not. The docs call circuit breaking "not coordinated", but the pages read do not say this about request counts | Measured in [milestone 2](milestone-2.md): B8 behaves as if they do not |

For A and E on Kubernetes, the runner will open a new connection for each request. Otherwise a reused connection would stick to one pod.

## Why there is a custom load runner

The first plan was to use k6. Its constant-arrival-rate mode [spaces requests evenly](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/), and independent users do not arrive that way. In the simulator, even spacing changes the result, mostly in favour of the approach this project proposes:

| Approach at 85% load | Random arrivals | Even arrivals |
|---|---|---|
| A | 25.09% | 24.25% |
| B1 | 12.86% | 11.40% |
| C | 3.64% | 1.12% |
| E | 6.06% | 5.71% |

The runner sends each job at its planned random time, even if earlier jobs are still running.

## When a run is thrown away

- 1% or more of requests are sent over 100 ms late.
- Any request fails without a clear answer.
- Worker and runner totals differ by more than 0.5%.
