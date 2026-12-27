# Your servers have room. So why do they refuse requests?

**Because your load balancer is guessing.** It is really many proxies, and none of them knows what the others sent. Put one shared counter in front of your pods and the guessing stops.

![One request, step by step. Proxy A thinks pod 1 is empty because it sent nothing there. Pod 1 is full, so the request is refused while pod 4 has 3 free slots. With one shared counter, the request goes to pod 4.](media/story.gif)

## Did it work?

![Refused out of every 100 requests: random pod 17.6, 8 proxies 14, 1 proxy 4.7, one shared counter 0](media/results.svg)

Same pods, same requests, measured on a real Kubernetes cluster. These are early numbers from 2 runs. The full benchmark is running.

## What goes wrong

This is about apps where each pod can only do a few jobs at once: making PDFs in a browser, running an AI model on a GPU, converting video. Here every pod has 4 slots. A 5th job is refused.

![Proxy A thinks pod 1 is empty. It is full, so the request is refused.](media/before.svg)

Look at proxy A. It never sent anything to pod 1, so its count says 0. But proxies B and C already filled it.

**More proxies make it worse.** Each one sees a smaller part of the traffic, so its count means less.

## Things that sound like a fix

| Try this | What happens |
|---|---|
| Kubernetes default | Picks a pod at random. It never looks at how busy the pod is |
| "Least request" setting | Picks the less busy of two random pods, but each proxy uses only its own count |
| Buy more pods | Works, but you pay for slots that sit empty |
| A queue inside each pod | Fewer errors, but people wait at one pod while another is free |

Google Cloud's load balancer is built this way too. It is a [pool of proxies](https://cloud.google.com/load-balancing/docs/proxy-only-subnets) that grows with your traffic, and its least request setting [compares two random pods](https://cloud.google.com/load-balancing/docs/backend-service). The numbers above come from Envoy, not from Google's own load balancer.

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

- **Real proxies on a real cluster.** The results chart is measured. The step-by-step pictures are a small example with made-up counts.
- **Predicted first.** A simulator predicted every result in the chart, and they all landed in the expected range.
- **Rules before results.** The [pass rules](docs/method.md) for the full benchmark were published before any full run.
- **Still early.** The chart is 2 runs at one load level. The full benchmark, with 4 load levels and 5 repeats, is next.
- **Fake jobs.** Workers wait on a timer. Real jobs also slow each other down, and that is not measured.

## Dig deeper

- [Method and pass rules](docs/method.md)
- [How the simulator was checked](docs/milestone-1.md)
- [Kubernetes setup and results](docs/milestone-2.md)
- [The simulator](simulator/sim.ts), [the worker](worker/slots.ts) and [the load runner](load/runner.ts)
