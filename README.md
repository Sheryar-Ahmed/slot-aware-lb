# Your servers have room. So why do they refuse requests?

**Because your load balancer is guessing.** It is really many proxies, and none of them knows what the others sent. Put one shared counter in front of your pods and the guessing stops.

![Requests flow through three proxies that count separately, and some are refused by a full pod while other pods have free slots. Then one shared counter takes over and every request finds a free slot.](media/flow.gif)

## Did it work?

![Refused out of every 100 requests: random pod 18.3, 8 proxies 15.5, 1 proxy 6.3, one shared counter 0](media/results.svg)

Same pods, same requests, measured on a real Kubernetes cluster. The full benchmark is 120 runs: 6 approaches, 4 load levels, 5 repeats.

**The catch:** at 85% load, the slowest 1% waited about half a second or more for a slot. At 110% load there is more work than slots, so 9.4% was refused. No load balancer can fix that.

<details>
<summary>All six approaches at every load level</summary>

![Refused requests by load and approach](results/full-2026-12-27/chart.svg)

[Full report](results/full-2026-12-27/report.md)

</details>

## What goes wrong

This is about apps where each pod can only do a few jobs at once: making PDFs in a browser, running an AI model on a GPU, converting video. Here every pod has 4 slots. A 5th job is refused.

![Proxy A thinks pod 1 is empty. It is full, so the request is refused.](media/before.svg)

Look at proxy A. It never sent anything to pod 1, so its count says 0. But proxies B and C already filled it.

**More proxies make it worse.** Each one sees a smaller part of the traffic, so its count means less.

## Things that sound like a fix

| Try this | What happens |
|---|---|
| Kubernetes default | Picks a pod at random. It never looks at how busy the pod is |
| "Least request" setting | Picks two pods at random and takes the less busy one. Each proxy uses only its own count |
| Buy more pods | Works, but you pay for slots that sit empty |
| A queue inside each pod | Fewer errors, but people wait at one pod while another is free |

Google Cloud's load balancer is built this way too. It is a [pool of proxies](https://cloud.google.com/load-balancing/docs/proxy-only-subnets) that grows with your traffic, and its least request setting [compares two random pods](https://cloud.google.com/load-balancing/docs/backend-service). The numbers above come from Envoy, not from Google's own load balancer. Envoy also has a mode that checks every pod. That is not tested here.

## What works

Let the load balancer send everything to HAProxy, and let HAProxy pick the pod. It sees every job, so it knows where there is room.

![One counter sees every job, so it picks pod 4. The request is served.](media/after.svg)

Three settings do the work:

```
balance leastconn           # pick the pod with the fewest jobs
default-server maxconn 4    # never send more than it can handle
timeout queue 2s            # all full? wait up to 2 seconds
```

[Full config](deploy/haproxy-queue.cfg)

## What it costs you

- **One HAProxy is one point of failure.** You can run two and give each one half of the slots, but then each sees only half the picture. That is not measured here yet.
- **The slot number has to be right.** Set it too high and pods overload. Too low and you waste money.
- **Waiting is not extra capacity.** If more work arrives than fits, something has to be refused.
- **You may not need this.** If one pod handles hundreds of requests at once, the default is fine.

## Try it

See the numbers in a few seconds. You need Node 22.18 or later:

```
npm install
npm run sim
```

Run the real thing with Docker, kind and kubectl:

```
npm run cluster:up
npm run cluster:bench
npm run cluster:down
```

## Can you trust these numbers?

- **Rules first.** The [pass rules](docs/method.md) were published before the benchmark ran. All 5 claims held in every repeat.
- **We got one thing wrong.** Envoy refused more than our simulator predicted. The reason was in Envoy's code: it can pick the same pod twice. [What happened](docs/milestone-3.md)
- **One rule was too easy.** We say [which one and why](docs/milestone-3.md).
- **Fake jobs.** Workers wait on a timer. Real jobs also slow each other down, and that is not measured.
- **The animation and diagrams** are small examples, picked to show the problem clearly. The charts are measured.

## Dig deeper

- [Method and pass rules](docs/method.md)
- [How the simulator was checked](docs/milestone-1.md)
- [Kubernetes setup](docs/milestone-2.md)
- [Full benchmark: what held and what did not](docs/milestone-3.md)
- [The simulator](simulator/sim.ts), [the worker](worker/slots.ts) and [the load runner](load/runner.ts)
