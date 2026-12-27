import { cpus } from "node:os";

/** Busy and total time of the whole machine. Linux containers see the host's counters here. */
function totals(): { busy: number; all: number } {
  let busy = 0;
  let all = 0;
  for (const { times } of cpus()) {
    const sum = times.user + times.nice + times.sys + times.irq + times.idle;
    all += sum;
    busy += sum - times.idle;
  }
  return { busy, all };
}

export interface CpuUse {
  mean: number;
  /** The busiest 10 seconds in a row. A plain average would hide a short overload. */
  peak10s: number;
}

/** Highest average over `width` neighbouring samples. */
export function peakWindow(samples: readonly number[], width: number): number {
  if (samples.length === 0) return 0;
  const size = Math.min(width, samples.length);
  let sum = samples.slice(0, size).reduce((a, b) => a + b, 0);
  let peak = sum;
  for (let i = size; i < samples.length; i++) {
    sum += samples[i]! - samples[i - size]!;
    peak = Math.max(peak, sum);
  }
  return peak / size;
}

/** Samples once a second, starting after `delayMs`. Call the result to stop. */
export function watchCpu(delayMs: number): () => CpuUse {
  const samples: number[] = [];
  let last = totals();
  let timer: NodeJS.Timeout | undefined;
  const begin = setTimeout(() => {
    last = totals();
    timer = setInterval(() => {
      const now = totals();
      if (now.all > last.all) samples.push((now.busy - last.busy) / (now.all - last.all));
      last = now;
    }, 1000);
  }, delayMs);
  return () => {
    clearTimeout(begin);
    clearInterval(timer);
    const sum = samples.reduce((a, b) => a + b, 0);
    return { mean: samples.length === 0 ? 0 : sum / samples.length, peak10s: peakWindow(samples, 10) };
  };
}
