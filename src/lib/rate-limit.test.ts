/** @jest-environment node */
import { eq, sql } from 'drizzle-orm';

import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import { rateLimits } from '@/lib/db/schema';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { hashIp } from '@/lib/security/ip';
import { nextIp } from '@/test/server';

const MINUTE = 60_000;
const ALLOWED = { allowed: true, retryAfterSeconds: 0 };

/** Two limiters with one name stand for two servers with one database. */
function twoServers(
  name: string,
  limit: number,
): [SharedRateLimiter, SharedRateLimiter] {
  return [
    new SharedRateLimiter(name, limit, MINUTE),
    new SharedRateLimiter(name, limit, MINUTE),
  ];
}

async function endWindow(key: string): Promise<void> {
  const db = await getDb();
  await db
    .update(rateLimits)
    .set({ resetsAt: sql`now() - interval '1 second'` })
    .where(eq(rateLimits.key, key));
}

/** Runs `work` with a database that does not answer. */
async function withoutDb(work: () => Promise<void>): Promise<void> {
  const holder = globalThis as { __db?: Promise<unknown> };
  const working = holder.__db;
  const down = Promise.reject(new Error('down'));
  down.catch(() => undefined);
  holder.__db = down;
  try {
    await work();
  } finally {
    holder.__db = working;
  }
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('SharedRateLimiter', () => {
  it('counts the requests to two servers together', async () => {
    const [one, two] = twoServers('shared', 2);
    const ip = nextIp();

    expect(await one.check(ip)).toEqual(ALLOWED);
    expect(await two.check(ip)).toEqual(ALLOWED);

    const refused = await one.check(ip);
    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThan(50);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect((await two.check(ip)).allowed).toBe(false);
  });

  it('lets exactly the limit through when requests arrive together', async () => {
    const [one, two] = twoServers('together', 5);
    const ip = nextIp();

    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => (i % 2 ? one : two).check(ip)),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(5);
  });

  it('counts each network and each limit apart', async () => {
    const [limiter] = twoServers('apart', 1);
    const [other] = twoServers('apart-too', 1);
    const ip = nextIp();

    expect(await limiter.check(ip)).toEqual(ALLOWED);
    expect((await limiter.check(ip)).allowed).toBe(false);
    expect(await limiter.check(nextIp())).toEqual(ALLOWED);
    expect(await other.check(ip)).toEqual(ALLOWED);
  });

  it('starts again at one when the window has ended', async () => {
    const [one, two] = twoServers('window', 2);
    const ip = nextIp();
    await one.check(ip);
    await one.check(ip);
    await endWindow(`window:${hashIp(ip)}`);

    expect(await two.check(ip)).toEqual(ALLOWED);
    expect(await two.check(ip)).toEqual(ALLOWED);
    expect((await two.check(ip)).allowed).toBe(false);
  });

  it('refuses a blocked network with no query, until its window ends', async () => {
    const [limiter] = twoServers('flood', 1);
    const ip = nextIp();
    await limiter.check(ip);
    await limiter.check(ip);

    // A query here would fail, log, and let the request through from memory.
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await withoutDb(async () => {
      expect((await limiter.check(ip)).allowed).toBe(false);
    });
    expect(log).not.toHaveBeenCalled();

    await endWindow(`flood:${hashIp(ip)}`);
    const later = Date.now() + MINUTE + 1000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    expect(await limiter.check(ip)).toEqual(ALLOWED);
  });

  it('stores a hash of the address, never the address', async () => {
    const [limiter] = twoServers('private', 1);
    const ip = nextIp();
    await limiter.check(ip);

    const db = await getDb();
    const keys = (await db.select().from(rateLimits)).map((row) => row.key);
    expect(keys).toContain(`private:${hashIp(ip)}`);
    expect(keys.join('\n')).not.toContain(ip);
  });

  it('still limits, in memory, when the database does not answer', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const [limiter] = twoServers('down', 2);
    const ip = nextIp();

    await withoutDb(async () => {
      expect(await limiter.check(ip)).toEqual(ALLOWED);
      expect(await limiter.check(ip)).toEqual(ALLOWED);
      expect((await limiter.check(ip)).allowed).toBe(false);
    });
    expect(log).toHaveBeenCalledWith(
      'Shared rate limit failed (down)',
      expect.any(Error),
    );
  });
});

describe('cleanup', () => {
  it('deletes finished windows and keeps live ones', async () => {
    const [limiter] = twoServers('cleanup', 5);
    const [done, live] = [nextIp(), nextIp()];
    await limiter.check(done);
    await limiter.check(live);
    await endWindow(`cleanup:${hashIp(done)}`);

    const db = await getDb();
    expect(await cleanupIfDue(db)).toBe(true);

    const keys = (await db.select().from(rateLimits)).map((row) => row.key);
    expect(keys).toContain(`cleanup:${hashIp(live)}`);
    expect(keys).not.toContain(`cleanup:${hashIp(done)}`);
  });
});
