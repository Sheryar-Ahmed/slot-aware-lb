# Milestone 3: the full benchmark

Run on 2026-12-27: 120 runs, none discarded, none missing. [Report](../results/full-2026-12-27/report.md) and [data](../results/full-2026-12-27/runs.json).

## What held

All five claims in the [method](method.md) held in every seed.

| Claim | At | Result, mean of 5 runs |
|---|---|---|
| Slot-aware routing alone cuts refusals | 70% load | 18.31% to 0.31% |
| The shared queue adds to that | 85% load | 3.58% to 0.00% |
| The cost of the queue is acceptable | 85% load | See below, this rule was too easy |
| Least request weakens with more proxies | 70% load | 6.30% with 1 proxy, 15.53% with 8 |
| Routing beats queueing alone | 70% load | 0.31% against 2.41% |

## What the simulator got wrong

Envoy with one proxy refused more than predicted at every load level, and two of its 20 runs fell outside the expected range.

The simulator compared two different random pods. [Envoy's code](https://github.com/envoyproxy/envoy/blob/v1.40.2/source/extensions/load_balancing_policies/least_request/least_request_lb.cc) draws each pod independently, so with 12 pods it compares a pod with itself once in 12 requests. Those requests are routed at random.

| Envoy, 1 proxy | 50% | 70% | 85% | 110% |
|---|---|---|---|---|
| Measured | 0.93% | 6.30% | 13.68% | 25.94% |
| Old simulator, two different pods | 0.44% | 5.52% | 12.68% | 25.44% |
| Fixed simulator, may repeat | 0.88% | 6.50% | 13.63% | 26.06% |

With the fix, all 20 runs with 1 proxy and 19 of the 20 with 8 proxies fall within the spread of 60 simulated runs. The report keeps the original predictions. The fix was made after seeing the results, so it explains them and does not count as a prediction.

## The rule that was too easy

H3 allowed the queue to add up to 1 second to p99. Jobs are capped at 8 seconds, so p99 was about 8 seconds with or without a queue, and the rule could hardly fail. The method said so before the run.

The time added on top of the job is the better number. At p99, the shared queue added 0.46 s at 85% load and 2.00 s at 110%. A queue inside each pod added 1.95 s and 1.98 s.

## Limits

- Envoy was tested with its default of two random choices. It also has a mode that checks every pod, which may do much better with one proxy. That is not tested.
- One HAProxy with one thread. Two instances would not share counts.
- Workers wait on a timer, so jobs do not slow each other down. The machines were at most 19% busy.
- One mix of job lengths, one fleet size and one slot count.
