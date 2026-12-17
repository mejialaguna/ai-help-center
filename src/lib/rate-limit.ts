interface Window {
  start: number;
  count: number;
}

/** The most visitor keys kept in memory at one time. */
const MAX_KEYS = 5000;

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the window resets. 0 when allowed. */
  retryAfterSeconds: number;
}

/**
 * Fixed-window limiter, kept in memory. It protects the API bill on a public
 * demo. Like the response cache it is per process; a shared store is the
 * production step.
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys: number = MAX_KEYS,
  ) {}

  check(key: string): RateLimitResult {
    const now = this.now();
    const current = this.windows.get(key);
    if (!current || now - current.start >= this.windowMs) {
      // Delete first so the map stays ordered by window start.
      this.windows.delete(key);
      this.makeRoom(now);
      this.windows.set(key, { start: now, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (current.count < this.limit) {
      current.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(
        (current.start + this.windowMs - now) / 1000,
      ),
    };
  }

  /**
   * Drops expired windows from the old end of the map. If the map is still
   * full, it drops the oldest live windows too, so memory has a hard limit.
   * A visitor whose live window is dropped gets a new one.
   */
  private makeRoom(now: number): void {
    for (const [key, window] of this.windows) {
      const expired = now - window.start >= this.windowMs;
      if (!expired && this.windows.size < this.maxKeys) {
        return;
      }
      this.windows.delete(key);
    }
  }
}
