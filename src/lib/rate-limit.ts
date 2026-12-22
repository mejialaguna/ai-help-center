import { sql } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import type { Db } from '@/lib/db/client';
import { rateLimits } from '@/lib/db/schema';
import { hashIp } from '@/lib/security/ip';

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
 * Fixed-window limiter, kept in memory, so each server process counts on its
 * own. Routes use SharedRateLimiter, which falls back to this one when the
 * database does not answer.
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

/**
 * Fixed-window limiter with its counts in the database, so every server
 * shares one count per network. `name` keeps the limits apart: two limiters
 * with one name would share a count.
 *
 * A network over its limit is remembered here until its window ends, so a
 * flood of refused requests does not become a flood of queries.
 *
 * If the database does not answer, this process counts in memory instead:
 * the limit gets looser, never absent.
 */
export class SharedRateLimiter {
  /** When each refused network may try again, in ms. */
  private readonly blockedUntil = new Map<string, number>();
  private readonly fallback: RateLimiter;

  constructor(
    private readonly name: string,
    private readonly limit: number,
    private readonly windowMs: number,
  ) {
    this.fallback = new RateLimiter(limit, windowMs);
  }

  async check(ip: string): Promise<RateLimitResult> {
    const wait = (this.blockedUntil.get(ip) ?? 0) - Date.now();
    if (wait > 0) {
      return { allowed: false, retryAfterSeconds: Math.ceil(wait / 1000) };
    }
    this.blockedUntil.delete(ip);
    try {
      const { count, secondsLeft } = await this.countRequest(await getDb(), ip);
      if (count <= this.limit) {
        return { allowed: true, retryAfterSeconds: 0 };
      }
      this.block(ip, secondsLeft);
      return { allowed: false, retryAfterSeconds: secondsLeft };
    } catch (error) {
      // eslint-disable-next-line no-console -- server log; holds no raw IP
      console.error(`Shared rate limit failed (${this.name})`, error);
      return this.fallback.check(ip);
    }
  }

  /**
   * Counts one request and reads the count, in one statement, so requests at
   * the same moment on two servers cannot both read the old count. A window
   * that has ended starts again at 1. All times are the database's clock, so
   * servers with different clocks agree. The count stops one past the limit.
   */
  private async countRequest(
    db: Db,
    ip: string,
  ): Promise<{ count: number; secondsLeft: number }> {
    const ended = sql`${rateLimits.resetsAt} <= now()`;
    const [row] = await db
      .insert(rateLimits)
      .values({
        key: `${this.name}:${hashIp(ip)}`,
        count: 1,
        resetsAt: sql`now() + ${this.windowMs}::double precision * interval '1 millisecond'`,
      })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${ended} then 1 else least(${rateLimits.count}, ${this.limit}::integer) + 1 end`,
          resetsAt: sql`case when ${ended} then excluded.resets_at else ${rateLimits.resetsAt} end`,
        },
      })
      .returning({
        count: rateLimits.count,
        secondsLeft: sql<number>`greatest(ceil(extract(epoch from ${rateLimits.resetsAt} - now())), 1)::integer`,
      });
    if (!row) {
      throw new Error('The rate limit query returned no row.');
    }
    return row;
  }

  private block(ip: string, seconds: number): void {
    const oldest = this.blockedUntil.keys().next();
    if (this.blockedUntil.size >= MAX_KEYS && !oldest.done) {
      this.blockedUntil.delete(oldest.value);
    }
    this.blockedUntil.set(ip, Date.now() + seconds * 1000);
  }
}
