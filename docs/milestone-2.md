# Milestone 2: all approaches on Kubernetes

**Status:** written, not yet run on a cluster.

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

If B8 lands in its predicted range, that supports the claim that Envoy replicas do not share request counts.

One seed at one load is a check that the system works. It is not a result to publish. That is milestone 3.

## Checked without a cluster

- The YAML files parse, and tests compare replicas, slots and queue limits with the simulator.
- The runner completed A, C, D and E against small stand-ins for the Service and HAProxy. This tests the runner, and says nothing about the real proxies.

## Still open

- Whether the Envoy and HAProxy configurations are accepted and behave as intended.
- Whether a standard GitHub runner has enough CPU for all 36 pods this setup starts. Runner CPU use is not recorded yet, and milestone 3 needs it to apply the 80% rule in the [method](method.md).
