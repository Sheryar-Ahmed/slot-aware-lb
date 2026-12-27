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

## Notes added before the first full run

2026-12-28. These fill gaps in the rules above. No pass mark was changed. Only smoke tests at 70% load had run by then.

- H3 and H4 must hold in every seed, like the others.
- **H3 is a weak test.** Jobs are capped at 8 s, so p99 is close to 8 s with or without a queue, and H3 can pass even if the queue adds real waiting time. The rule stays as published. The report also shows the p99 of the added time alone, which is the number to judge the queue by.
- A claim is "not supported" if any valid seed contradicts it, and "undecided" if a run it needs is missing or discarded.
- "CPU passes 80%" means the average over the busiest 10 seconds of the measured period, for the whole machine.
- The minimum refusal share is calculated from the jobs in each run, because random jobs do not add up to exactly 110%. A run is discarded if it refuses over 2 percentage points less than that. In 300 simulated runs, the largest dip caused by the edges of the measured window was 1 point.
- All six approaches for one load and one seed run on the same machine, in shuffled order.
- A run is also discarded if a request fails without a clear answer, if a proxy that never refuses returns a 503, or if some workers got no requests.

## Note added after the full run

2026-12-28. The simulator now lets a proxy draw the same pod twice, as Envoy does. This changes later predictions for B1 and B8. The published report keeps the predictions made before the run. See [milestone 3](milestone-3.md).
