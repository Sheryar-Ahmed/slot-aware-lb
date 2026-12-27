import { Agent, request } from "node:http";

/**
 * Answers one question on a real cluster: does a Service pick a pod for each
 * connection or for each request? Sends the same requests both ways.
 */
const url = process.env.PROBE_URL ?? "http://worker.slot-lb.svc.cluster.local:8080";
const REQUESTS = 60;

async function podsReached(keepAlive: boolean): Promise<number> {
  const agent = new Agent({ keepAlive, maxSockets: 1 });
  const pods = new Set<string>();
  for (let i = 0; i < REQUESTS; i++) {
    pods.add(
      await new Promise<string>((resolve, reject) => {
        const req = request(`${url}/work?ms=1`, { method: "POST", agent }, (res) => {
          res.resume();
          res.on("end", () => resolve(String(res.headers["x-worker"])));
        });
        req.on("error", reject);
        req.end();
      }),
    );
  }
  agent.destroy();
  return pods.size;
}

const reused = await podsReached(true);
const fresh = await podsReached(false);
console.log(`${REQUESTS} requests on one reused connection reached ${reused} pod(s)`);
console.log(`${REQUESTS} requests on new connections reached ${fresh} pod(s)`);
const perConnection = reused === 1 && fresh > 1;
console.log(perConnection ? "PASS: the Service picks a pod per connection" : "FAIL: not what we assumed");
process.exitCode = perConnection ? 0 : 1;
