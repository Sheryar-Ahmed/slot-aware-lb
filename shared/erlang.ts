/**
 * Erlang B: the share of random arrivals refused by `slots` slots with no queue.
 * `offered` is the average number of slots the work would need. The answer
 * depends only on the average job length, not on its distribution.
 */
export function erlangB(slots: number, offered: number): number {
  let blocked = 1;
  for (let n = 1; n <= slots; n++) blocked = (offered * blocked) / (n + offered * blocked);
  return blocked;
}

/** Random routing splits the fleet into separate pods that cannot help each other. */
export function randomRoutingRefusal(slotsPerPod: number, load: number): number {
  return erlangB(slotsPerPod, slotsPerPod * load);
}

/** Slot-aware routing without a queue behaves like one large pod. */
export function pooledRefusal(pods: number, slotsPerPod: number, load: number): number {
  return erlangB(pods * slotsPerPod, pods * slotsPerPod * load);
}
