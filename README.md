# slot-aware-lb

Some services can only do a few things at once, such as a browser renderer with 4 tabs. Each pod has a fixed number of slots and refuses work when they are full. This project measures why such a service refuses requests while most of its slots are free, and what stops it.

**Status:** all six approaches run on Kubernetes and pass a smoke test. The full benchmark, with four load levels and five repeats, has not run yet.

## First results on Kubernetes

One run at 70% load, with the same 1,344 requests sent through each approach:

| Approach | Refused | Predicted |
|---|---|---|
| A. Kubernetes Service (random) | 17.19% | 16.48% |
| B8. Envoy least request, 8 replicas | 14.43% | 13.19% |
| B1. Envoy least request, 1 replica | 4.24% | 3.85% |
| E. Random, 2 s queue in each pod | 1.12% | 1.70% |
| C. HAProxy, slot-aware, no queue | 0.07% | 0.07% |
| D. HAProxy, slot-aware, 2 s shared queue | 0.00% | 0.00% |

A refused 231 requests, each one while another pod had a free slot. This is a single run, so it shows that the setup works. It is not the final result. Details are in [milestone 2](docs/milestone-2.md).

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

A and C also agree with the Erlang B formula from queueing theory, and the tests check this.

## Measured locally

Real workers over HTTP on one laptop, with the load runner picking a random worker:

| Approach | Load | Requests | Measured | Predicted |
|---|---|---|---|---|
| A | 50% | 7,136 | 8.53% | 8.58% |
| A | 70% | 9,952 | 17.78% | 17.83% |
| E | 70% | 9,952 | 2.09% | 2.07% |

Each row is 6 runs. Here the simulator repeats the exact jobs and routing of each run, so luck plays no part, and all 18 runs are within 0.5 percentage points of their prediction. Every refusal happened while another worker had a free slot.

Per-run numbers are in [results/local-2026-12-27T220850/summary.json](results/local-2026-12-27T220850/summary.json).

## Run it

Needs Node 22.18 or later.

```
npm install
npm test
npm run sim
npm run bench:local
```

On a machine with Docker, kind and kubectl:

```
npm run cluster:up
npm run cluster:bench
npm run cluster:down
```

The default cluster run sends 75 seconds of traffic through each approach at 70% load.

`npm run sim` prints the predictions in a few seconds. `npm run bench:local` takes about 2 minutes.

## Limits

- The local run does not test kube-proxy, Envoy or HAProxy. The runner chooses the pod itself.
- Workers wait on a timer and use almost no CPU. Real jobs also slow each other down.
- The local workers share one process, so they do not show network or scheduling effects between machines.
- The simulator assumes proxies start with no shared knowledge and that routing takes no time.

More detail: [method and pass rules](docs/method.md), [milestone 1](docs/milestone-1.md) and [milestone 2](docs/milestone-2.md).
