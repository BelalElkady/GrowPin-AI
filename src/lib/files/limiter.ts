export type Limited<T> = { ran: true; value: T } | { ran: false };

/**
 * Runs at most `max` jobs at once; the rest wait in a FIFO queue. A job that waits longer than
 * `maxWaitMs`, or that arrives when `maxQueue` jobs are already waiting, is not run at all
 * (`{ ran: false }`), so a burst can never pile up unbounded work or memory.
 */
export function createLimiter(max: number, maxQueue: number) {
  let active = 0;
  const waiters: Array<() => void> = [];

  // A finished job hands its slot straight to the next waiter, or frees it.
  const release = () => {
    const next = waiters.shift();
    if (next) next();
    else active--;
  };

  return {
    get active() {
      return active;
    },
    get queued() {
      return waiters.length;
    },
    async run<T>(job: () => Promise<T>, maxWaitMs: number): Promise<Limited<T>> {
      if (active < max) {
        active++;
      } else {
        if (waiters.length >= maxQueue) return { ran: false };
        const granted = await new Promise<boolean>((resolve) => {
          const grant = () => {
            clearTimeout(timer);
            resolve(true);
          };
          const timer = setTimeout(() => {
            const i = waiters.indexOf(grant);
            if (i >= 0) waiters.splice(i, 1);
            resolve(false);
          }, maxWaitMs);
          waiters.push(grant);
        });
        if (!granted) return { ran: false };
      }
      try {
        return { ran: true, value: await job() };
      } finally {
        release();
      }
    },
  };
}
