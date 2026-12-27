# Your servers have room. So why do they refuse requests?

**Same servers, same traffic. One refuses about 1 in 6 requests. The other refuses none. The only change is how requests are handed out.**

![Two groups of 12 pods get the same requests. Random routing refuses 16 of 115 while pods sit idle. Slot-aware routing refuses none.](media/hero.gif)

## The problem

Some apps can only do a few things at once: a browser that makes PDFs, a GPU that runs a model, a video converter. Give each copy (a "pod") 4 job slots and it says "busy" to the 5th request.

Kubernetes doesn't know that. In its usual setup it picks a pod **at random**. Some pods get swamped while others sit idle, and your users see errors.

The usual reaction is to buy more servers. You probably don't need them yet.

## The result

![Requests refused at 70% load: random pod 17.6%, slot-aware with a short wait 0%](media/results.svg)

## The fix

Send each request to a pod that has room. If every pod is full, wait a moment before giving up.

![A request goes to the pod with most room. If all are full it waits up to 2 seconds. Only then is it refused.](media/how-it-works.svg)

In HAProxy, three settings do the work:

```
balance leastconn           # pick the pod with the fewest jobs
default-server maxconn 4    # never send more than it can handle
timeout queue 2s            # all full? wait up to 2 seconds
```

[Full config](deploy/haproxy-queue.cfg)

## The surprise: more proxies made it worse

Envoy can also prefer less busy pods. With 1 proxy it refused 4.7%. With 8 proxies it refused 14%, close to random.

![Two proxies each see only their own two requests, while the pod is already full](media/blind-proxies.svg)

## The trade-offs

| Choice | You get | You pay |
|---|---|---|
| Random (Kubernetes default) | Nothing to run | Errors while pods sit idle |
| Let each pod keep its own queue | Few errors, no new parts | People wait at one pod while another is free |
| Slot-aware, no queue | Almost no errors at 70% load | Errors as soon as every slot is taken |
| **Slot-aware + short queue** | **Fewest errors** | **Some waits, and one more thing to run** |

Know this before you copy it:

- **One balancer is one point of failure.** Two of them would not share counts. That is not tested here yet.
- **The slot number has to be right.** Set it too high and pods overload. Too low and you waste money.
- **A queue is not extra capacity.** If more work arrives than fits, something has to be refused.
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

- **Real proxies on a real cluster.** The results chart is measured, not simulated. The animation comes from the simulator.
- **Predicted first.** A simulator predicted every result, and all of them landed in the expected range.
- **Rules before results.** The [pass rules](docs/method.md) for the full benchmark were published before any full run.
- **Still early.** The chart is 2 runs at one load level. The full benchmark, with 4 load levels and 5 repeats, is next.
- **Fake jobs.** Workers wait on a timer. Real jobs also slow each other down, and that is not measured.

## Dig deeper

- [Method and pass rules](docs/method.md)
- [How the simulator was checked](docs/milestone-1.md)
- [Kubernetes setup and results](docs/milestone-2.md)
- [The simulator](simulator/sim.ts), [the worker](worker/slots.ts) and [the load runner](load/runner.ts)
