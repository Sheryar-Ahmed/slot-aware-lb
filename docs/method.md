# Method

Written on 2026-12-28, before any run on Kubernetes. Later changes get a dated note at the end.

## Question

Why does a service with a fixed number of slots refuse requests while most of its slots are free, and what is the smallest change that stops it?

## Approaches

| ID | Routing | Queue | Purpose |
|---|---|---|---|
| A | Random (Kubernetes Service) | None | The usual starting point |
| B1 | Least request (1 Envoy) | None | Best case for this setting |
| B8 | Least request (8 Envoys) | None | Shows what happens when proxies count separately |
| C | Slot-aware (HAProxy) | None | Effect of routing alone |
| D | Slot-aware (HAProxy) | Shared, 2 s | The proposed answer |
| E | Random (Kubernetes Service) | 2 s in each worker | Effect of queueing alone |

## Full benchmark settings

- 12 workers with 4 slots each. Jobs average 1.5 s with a long tail, capped at 8 s.
- Load levels: 50%, 70%, 85% and 110% of all slots.
- Random arrivals, sent on schedule even when the system is slow.
- 1 minute of warm-up, then 4 minutes measured. Five seeds for each combination, and every approach gets the same jobs.

The main measure is refused requests as a share of all requests. It is always shown next to latency, because a long enough queue can hide any refusal rate.

## What counts as support

| # | Hypothesis | Supported if |
|---|---|---|
| H1 | Slot-aware routing alone cuts refusals | At 70%, C is at least 80% below A in every seed |
| H2 | The shared queue adds to that | At 85%, D is at least 80% below C in every seed |
| H3 | The cost of the queue is acceptable | At 85%, D adds under 1 s to p99 compared with C |
| H4 | Least request weakens with more proxies | At 70%, B8 refuses at least twice as much as B1 |
| H5 | Routing beats queueing alone | At 70%, C refuses less than E in every seed |

Failed hypotheses are published too.

## When a run is thrown away

- The machine's CPU passes 80%.
- 1% or more of requests are sent over 100 ms late.
- An approach refuses clearly less than the work that cannot fit (9.1% at 110% load).
- Worker and runner totals differ by more than 0.5%.

Discarded runs are listed with the reason.
