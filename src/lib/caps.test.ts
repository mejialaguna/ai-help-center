/** @jest-environment node */
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { makeUser } from '@/test/server';

import { budgetReached, consumeAiRequest, usageStatus } from './caps';
import { addSpend } from './usage';

const DAY = '2026-12-17';
let n = 0;

function visitor(ipHash = `ip-${(n += 1)}`): Identity {
  n += 1;
  return {
    kind: 'visitor',
    visitorId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    ipHash,
  };
}

describe('consumeAiRequest', () => {
  it('lets a visitor use exactly the daily limit', async () => {
    const db = await getDb();
    const who = visitor();
    for (let i = 1; i <= env.ANON_DAILY_LIMIT; i += 1) {
      const result = await consumeAiRequest(db, who, DAY);
      expect(result.allowed).toBe(true);
      expect(result.usage.remaining).toBe(env.ANON_DAILY_LIMIT - i);
    }
    const over = await consumeAiRequest(db, who, DAY);
    expect(over.allowed).toBe(false);
    expect(over.usage.remaining).toBe(0);
  });

  it('keeps counting by IP when the visitor clears cookies', async () => {
    const db = await getDb();
    const ipHash = 'shared-network';
    for (let i = 0; i < env.ANON_DAILY_LIMIT; i += 1) {
      await consumeAiRequest(db, visitor(ipHash), DAY);
    }
    // A brand-new cookie on the same network is still over the limit.
    expect((await consumeAiRequest(db, visitor(ipHash), DAY)).allowed).toBe(
      false,
    );
  });

  it('starts again on a new day', async () => {
    const db = await getDb();
    const who = visitor();
    for (let i = 0; i <= env.ANON_DAILY_LIMIT; i += 1) {
      await consumeAiRequest(db, who, DAY);
    }
    expect((await consumeAiRequest(db, who, '2026-12-18')).allowed).toBe(true);
  });

  it('gives a signed-in user the user limit, and an admin no limit', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'user@example.com');
    const asUser: Identity = { kind: 'user', user, ipHash: 'x' };
    expect((await consumeAiRequest(db, asUser, DAY)).usage).toMatchObject({
      kind: 'user',
      limit: env.USER_DAILY_LIMIT,
      remaining: env.USER_DAILY_LIMIT - 1,
    });

    const { user: admin } = await makeUser(db, 'admin@example.com', 'admin');
    const asAdmin: Identity = { kind: 'user', user: admin, ipHash: 'x' };
    const result = await consumeAiRequest(db, asAdmin, DAY);
    expect(result).toEqual({
      allowed: true,
      usage: { kind: 'admin', limit: null, used: 0, remaining: null },
    });
  });

  it('reports usage without counting', async () => {
    const db = await getDb();
    const who = visitor();
    await consumeAiRequest(db, who, DAY);
    expect((await usageStatus(db, who, DAY)).used).toBe(1);
    expect((await usageStatus(db, who, DAY)).used).toBe(1);
  });

  it('counts two requests at the same moment as two', async () => {
    const db = await getDb();
    const who = visitor();
    await Promise.all([
      consumeAiRequest(db, who, DAY),
      consumeAiRequest(db, who, DAY),
    ]);
    expect((await usageStatus(db, who, DAY)).used).toBe(2);
  });
});

describe('budgetReached', () => {
  it('turns true when the day spend reaches the budget', async () => {
    const db = await getDb();
    expect(await budgetReached(db, '2026-01-01')).toBe(false);
    await addSpend(db, '2026-01-01', env.DAILY_BUDGET_USD - 0.01);
    expect(await budgetReached(db, '2026-01-01')).toBe(false);
    await addSpend(db, '2026-01-01', 0.01);
    expect(await budgetReached(db, '2026-01-01')).toBe(true);
  });
});
