# Milestone 2: all approaches on Kubernetes

**Status:** the smoke test passes on GitHub Actions.

## Setup

One kind cluster holds everything. Approaches run one at a time in shuffled order, with the same jobs.

| Approach | Path |
|---|---|
| A | Service to 12 workers |
| B1, B8 | Envoy with 1 or 8 replicas, least request with default settings |
| C | HAProxy, `leastconn`, 4 jobs per worker, refuses when all slots are taken |
| D | Same, but the rest wait up to 2 s |
| E | Service to 12 workers that each queue for up to 2 s |

- **HAProxy runs one thread,** so there is one view of which slots are taken. It reports ready only when it sees all 12 workers.
- **Each Envoy runs one worker thread.** Only the number of replicas differs between B1 and B8.
- **Every request opens a new connection.** A Service picks a pod per connection, so a reused one would stick to a single pod.

## What the smoke test checks

1. Both proxies accept their configuration files.
2. A Service picks a pod per connection. `load/probe-service.ts` tests this directly.
3. Each approach refuses about what the simulator predicts at 70% load. The allowed range covers 99.8% of random routings, plus 0.5 percentage points for delays the simulator does not have.
4. The runner and the workers agree on the totals, and all 12 workers were used.

One seed at one load is a check that the system works. It is not a result to publish. That is milestone 3.

## First run, 2026-12-27

70% load, seed 1, 1,344 measured requests for each approach. Every run was valid.

| Approach | Refused | Predicted | Accepted range before the 0.5 point allowance | p50 | p99 |
|---|---|---|---|---|---|
| A | 17.19% | 16.48% | 13.54% to 18.90% | 967 ms | 7,797 ms |
| B1 | 4.24% | 3.85% | 2.46% to 5.13% | 963 ms | 7,798 ms |
| B8 | 14.43% | 13.19% | 10.86% to 15.55% | 931 ms | 7,298 ms |
| C | 0.07% | 0.07% | 0.07% | 964 ms | 7,545 ms |
| D | 0.00% | 0.00% | 0.00% | 963 ms | 7,546 ms |
| E | 1.12% | 1.70% | 0.30% to 3.57% | 1,218 ms | 7,463 ms |

Numbers: [summary.json](../results/cluster-smoke-2026-12-27/summary.json).

A second run with the same requests gave the same ranking: A 17.93%, B8 13.47%, B1 5.06%, E 1.71%, C 0.07% and D 0.00% ([summary.json](../results/cluster-smoke-2026-12-27-second/summary.json)).

- **C refused one request,** when all 48 slots were busy. Every refusal in A, B1, B8 and E happened while another pod had a free slot.
- **Envoy replicas appear to count separately.** B8 landed in the range predicted for proxies that do not share counts, and refused over three times as much as B1.
- **A Service picks a pod per connection.** 60 requests on one reused connection reached 1 pod. On new connections they reached all 12.
- **Latency covers served requests only.** Approaches that refuse more have fewer requests in their p50 and p99.

## Still open

- Whether the shared queue in D is worth having. At 70% load C and D differ by one request.
- Queue time inside HAProxy is not recorded separately. It only shows up in total latency.
- CPU use of the test machine is not recorded, so the 80% rule in the [method](method.md) cannot be applied yet.
