export interface Lease {
  waitMs: number;
  release(): void;
}

interface Waiter {
  since: number;
  timer: NodeJS.Timeout;
  settle(lease: Lease | null): void;
}

/** A fixed number of slots with an optional first-in, first-out wait. */
export class SlotPool {
  readonly slots: number;
  readonly queueMs: number;
  #inUse = 0;
  #waiters: Waiter[] = [];

  constructor(slots: number, queueMs = 0) {
    if (!Number.isInteger(slots) || slots < 1) throw new Error("slots must be a positive integer");
    if (!Number.isFinite(queueMs) || queueMs < 0) throw new Error("queueMs must be zero or more");
    this.slots = slots;
    this.queueMs = queueMs;
  }

  get inUse(): number {
    return this.#inUse;
  }

  get queued(): number {
    return this.#waiters.length;
  }

  /** Resolves to null when no slot became free in time, or the caller went away. */
  acquire(signal?: AbortSignal): Promise<Lease | null> {
    if (signal?.aborted) return Promise.resolve(null);
    if (this.#inUse < this.slots) {
      this.#inUse += 1;
      return Promise.resolve(this.#lease(0));
    }
    if (this.queueMs === 0) return Promise.resolve(null);

    return new Promise((resolve) => {
      const leave = (): void => {
        this.#waiters = this.#waiters.filter((w) => w !== waiter);
        waiter.settle(null);
      };
      const waiter: Waiter = {
        since: performance.now(),
        timer: setTimeout(leave, this.queueMs),
        settle: (lease) => {
          clearTimeout(waiter.timer);
          signal?.removeEventListener("abort", leave);
          resolve(lease);
        },
      };
      signal?.addEventListener("abort", leave, { once: true });
      this.#waiters.push(waiter);
    });
  }

  #lease(waitMs: number): Lease {
    let released = false;
    return {
      waitMs,
      release: () => {
        if (released) return;
        released = true;
        const next = this.#waiters.shift();
        // Hand the slot straight over, so a new arrival cannot jump the queue.
        if (next) next.settle(this.#lease(performance.now() - next.since));
        else this.#inUse -= 1;
      },
    };
  }
}
