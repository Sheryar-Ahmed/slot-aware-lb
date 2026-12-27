# Full benchmark

120 of 120 planned runs finished, 0 were discarded. 12 pods with 4 slots each. 60 s of warm-up, then 240 s measured. The rules come from the method, which was published before these runs.

![Refused requests by load and approach](chart.svg)

## Hypotheses

| # | Claim | Supported if | Verdict |
| --- | --- | --- | --- |
| H1 | Slot-aware routing alone cuts refusals | At 70%, C is at least 80% below A in every seed | **Supported** |
| H2 | The shared queue adds to that | At 85%, D is at least 80% below C in every seed | **Supported** |
| H3 | The cost of the queue is acceptable | At 85%, D adds under 1 s to p99 compared with C, in every seed | **Supported** |
| H4 | Least request weakens with more proxies | At 70%, B8 refuses at least twice as much as B1 in every seed | **Supported** |
| H5 | Routing beats queueing alone | At 70%, C refuses less than E in every seed | **Supported** |

- H1: seed 1: 18.75% to 0.44%; seed 2: 18.87% to 0.09%; seed 3: 18.00% to 0.19%; seed 4: 18.71% to 0.28%; seed 5: 17.24% to 0.56%
- H2: seed 1: 3.55% to 0.00%; seed 2: 3.50% to 0.00%; seed 3: 3.67% to 0.00%; seed 4: 3.49% to 0.00%; seed 5: 3.70% to 0.00%
- H3: seed 1: +0 ms (p99 of added time alone: 7 to 768 ms); seed 2: +0 ms (p99 of added time alone: 6 to 418 ms); seed 3: +0 ms (p99 of added time alone: 8 to 394 ms); seed 4: +0 ms (p99 of added time alone: 9 to 358 ms); seed 5: -0 ms (p99 of added time alone: 4 to 377 ms)
- H4: seed 1: 6.64% to 15.25%; seed 2: 6.36% to 15.48%; seed 3: 6.33% to 15.66%; seed 4: 6.00% to 15.64%; seed 5: 6.17% to 15.62%
- H5: seed 1: C 0.44%, E 2.59%; seed 2: C 0.09%, E 2.58%; seed 3: C 0.19%, E 2.71%; seed 4: C 0.28%, E 1.85%; seed 5: C 0.56%, E 2.35%

## Refused requests

Mean of the valid runs, with the lowest and highest run in brackets.

| Approach | 50% load | 70% load | 85% load | 110% load |
| --- | --- | --- | --- | --- |
| A. Random pod, no queue | 9.00% (8.74% to 9.50%) | 18.31% (17.24% to 18.87%) | 24.96% (24.43% to 25.88%) | 34.74% (34.06% to 35.07%) |
| B1. Least request, 1 proxy | 0.93% (0.57% to 1.16%) | 6.30% (6.00% to 6.64%) | 13.68% (13.47% to 14.00%) | 25.94% (25.29% to 26.82%) |
| B8. Least request, 8 proxies | 6.86% (6.53% to 7.57%) | 15.53% (15.25% to 15.66%) | 22.38% (21.56% to 23.46%) | 33.05% (32.75% to 33.38%) |
| C. Slot-aware, no queue | 0.00% (0.00% to 0.00%) | 0.31% (0.09% to 0.56%) | 3.58% (3.49% to 3.70%) | 16.42% (15.29% to 17.00%) |
| D. Slot-aware, 2 s shared queue | 0.00% (0.00% to 0.00%) | 0.00% (0.00% to 0.00%) | 0.00% (0.00% to 0.00%) | 9.36% (8.37% to 10.15%) |
| E. Random pod, 2 s queue in each pod | 0.49% (0.13% to 0.76%) | 2.41% (1.85% to 2.71%) | 6.01% (5.65% to 6.49%) | 15.65% (15.10% to 15.97%) |

Predicted by the simulator for the same jobs:

| Approach | 50% load | 70% load | 85% load | 110% load |
| --- | --- | --- | --- | --- |
| A. Random pod, no queue | 9.42% | 18.33% | 25.00% | 34.95% |
| B1. Least request, 1 proxy | 0.44% | 5.52% | 12.68% | 25.44% |
| B8. Least request, 8 proxies | 6.52% | 15.11% | 22.04% | 32.68% |
| C. Slot-aware, no queue | 0.00% | 0.31% | 3.54% | 16.39% |
| D. Slot-aware, 2 s shared queue | 0.00% | 0.00% | 0.00% | 9.43% |
| E. Random pod, 2 s queue in each pod | 0.50% | 2.50% | 5.98% | 15.91% |

## Time for served requests

p50 / p99 in seconds, mean of the valid runs. Refused requests are not included, so read this together with the table above.

| Approach | 50% load | 70% load | 85% load | 110% load |
| --- | --- | --- | --- | --- |
| A. Random pod, no queue | 1.03 / 7.99 | 1.03 / 7.96 | 1.03 / 8.00 | 1.03 / 7.98 |
| B1. Least request, 1 proxy | 1.03 / 7.97 | 1.03 / 8.00 | 1.03 / 8.00 | 1.03 / 7.93 |
| B8. Least request, 8 proxies | 1.03 / 7.93 | 1.03 / 7.99 | 1.03 / 7.97 | 1.03 / 8.00 |
| C. Slot-aware, no queue | 1.03 / 7.97 | 1.03 / 8.00 | 1.03 / 8.00 | 1.03 / 7.98 |
| D. Slot-aware, 2 s shared queue | 1.03 / 7.97 | 1.03 / 8.00 | 1.06 / 8.00 | 2.78 / 9.53 |
| E. Random pod, 2 s queue in each pod | 1.15 / 7.97 | 1.35 / 8.00 | 1.62 / 8.04 | 2.11 / 8.60 |

Time added on top of the job itself, p99 in seconds. This is mostly queueing.

| Approach | 50% load | 70% load | 85% load | 110% load |
| --- | --- | --- | --- | --- |
| A. Random pod, no queue | 0.01 | 0.01 | 0.01 | 0.01 |
| B1. Least request, 1 proxy | 0.01 | 0.01 | 0.01 | 0.01 |
| B8. Least request, 8 proxies | 0.01 | 0.01 | 0.01 | 0.01 |
| C. Slot-aware, no queue | 0.01 | 0.01 | 0.01 | 0.01 |
| D. Slot-aware, 2 s shared queue | 0.01 | 0.03 | 0.46 | 2.00 |
| E. Random pod, 2 s queue in each pod | 1.49 | 1.86 | 1.95 | 1.98 |

## Discarded runs

None.

## Missing runs

None.

## Runs outside the simulator's range

These count. The simulator was wrong about them, or the system did something it does not model.

- B1 at 85%, seed 4: measured 14.00%, expected 11.59% to 13.31%
- B1 at 85%, seed 5: measured 13.47%, expected 11.04% to 12.93%

## Runs where HAProxy overfilled a pod

None.

## Machines

Busiest 10 seconds of any run: 19% CPU.

- 4 x AMD EPYC 7763 64-Core Processor
- 4 x AMD EPYC 9V45 96-Core Processor
- 4 x AMD EPYC 9V74 80-Core Processor
- 4 x INTEL(R) XEON(R) PLATINUM 8573C
- 4 x Intel(R) Xeon(R) 6973P-C
- 4 x Intel(R) Xeon(R) 6975P-C
- 4 x Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz
