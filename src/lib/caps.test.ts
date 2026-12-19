/** @jest-environment node */
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { makeUser } from '@/test/server';

import {
  ADMIN_BUDGET_MULTIPLE,
  budgetReached,
  chargePerson,
  consumeAiRequest,
  usageStatus,
} from './caps';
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
      heldUsd: 0,
      usage: {
        kind: 'admin',
        limit: null,
        used: 0,
        remaining: null,
        budgetUsd: null,
        spentUsd: 0,
        budgetRemainingUsd: null,
      },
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

  it('turns true at a multiple of the budget only when the spend reaches it', async () => {
    const db = await getDb();
    const day = '2026-01-02';
    await addSpend(
      db,
      day,
      env.DAILY_BUDGET_USD * ADMIN_BUDGET_MULTIPLE - 0.01,
    );
    expect(await budgetReached(db, day)).toBe(true);
    expect(await budgetReached(db, day, ADMIN_BUDGET_MULTIPLE)).toBe(false);
    await addSpend(db, day, 0.01);
    expect(await budgetReached(db, day, ADMIN_BUDGET_MULTIPLE)).toBe(true);
  });
});

describe('the daily dollar allowance', () => {
  it('stops a visitor at the allowance, with requests left, and does not count the refused request', async () => {
    const db = await getDb();
    const who = visitor();
    await consumeAiRequest(db, who, DAY);
    await chargePerson(db, who, DAY, env.ANON_DAILY_BUDGET_USD);

    const refused = await consumeAiRequest(db, who, DAY);
    expect(refused.allowed).toBe(false);
    expect(refused.usage).toMatchObject({
      reached: 'budget',
      used: 1,
      remaining: env.ANON_DAILY_LIMIT - 1,
      budgetUsd: env.ANON_DAILY_BUDGET_USD,
      budgetRemainingUsd: 0,
    });
    expect((await usageStatus(db, who, DAY)).used).toBe(1);
  });

  it('says which cap stopped the request when the count runs out first', async () => {
    const db = await getDb();
    const who = visitor();
    for (let i = 0; i < env.ANON_DAILY_LIMIT; i += 1) {
      await consumeAiRequest(db, who, DAY);
    }
    const over = await consumeAiRequest(db, who, DAY);
    expect(over.allowed).toBe(false);
    expect(over.usage.reached).toBe('requests');
    expect(over.usage.budgetRemainingUsd).toBe(env.ANON_DAILY_BUDGET_USD);
  });

  it('keeps counting spend by IP when the visitor clears cookies', async () => {
    const db = await getDb();
    const ipHash = 'shared-spend-network';
    await chargePerson(db, visitor(ipHash), DAY, env.ANON_DAILY_BUDGET_USD);
    const fresh = await consumeAiRequest(db, visitor(ipHash), DAY);
    expect(fresh).toMatchObject({
      allowed: false,
      usage: { reached: 'budget' },
    });
  });

  it('gives a user the default allowance, or the one the admin set, from the next request', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'budget@example.com');
    const asUser: Identity = { kind: 'user', user, ipHash: 'x' };
    await chargePerson(db, asUser, DAY, env.USER_DAILY_BUDGET_USD + 0.01);
    expect((await consumeAiRequest(db, asUser, DAY)).allowed).toBe(false);

    // The admin raises this user to $5: the same day now has $2.99 left.
    const raised: Identity = {
      ...asUser,
      user: { ...user, dailyBudgetMicroUsd: 5_000_000 },
    };
    const allowed = await consumeAiRequest(db, raised, DAY);
    expect(allowed.allowed).toBe(true);
    expect(allowed.usage).toMatchObject({ budgetUsd: 5 });
    expect(allowed.usage.budgetRemainingUsd).toBeCloseTo(2.99);
  });

  it('holds the cost as part of the check, so two requests at once cannot both use the last of it', async () => {
    const db = await getDb();
    const who = visitor();
    await chargePerson(db, who, DAY, env.ANON_DAILY_BUDGET_USD - 0.05);

    const [first, second] = await Promise.all([
      consumeAiRequest(db, who, DAY, 0.06),
      consumeAiRequest(db, who, DAY, 0.06),
    ]);
    const results = [first, second];
    expect(results.filter((result) => result.allowed)).toHaveLength(1);
    expect(results.find((result) => !result.allowed)?.usage.reached).toBe(
      'budget',
    );
    expect(results.map((result) => result.heldUsd).sort()).toEqual([0, 0.06]);
    // The refused one took its hold back; the allowed one's hold stays.
    expect((await usageStatus(db, who, DAY)).spentUsd).toBeCloseTo(
      env.ANON_DAILY_BUDGET_USD + 0.01,
    );
  });

  it('gives the hold back when the request count stops the request', async () => {
    const db = await getDb();
    const who = visitor();
    for (let i = 0; i < env.ANON_DAILY_LIMIT; i += 1) {
      await consumeAiRequest(db, who, DAY);
    }
    const over = await consumeAiRequest(db, who, DAY, 0.2);
    expect(over).toMatchObject({ allowed: false, heldUsd: 0 });
    expect((await usageStatus(db, who, DAY)).spentUsd).toBe(0);
  });

  it('refills at the start of a new UTC day', async () => {
    const db = await getDb();
    const who = visitor();
    await chargePerson(db, who, DAY, 5);
    const nextDay = await usageStatus(db, who, '2026-12-18');
    expect(nextDay.budgetRemainingUsd).toBe(env.ANON_DAILY_BUDGET_USD);
  });

  it('never goes below zero, and never charges an admin', async () => {
    const db = await getDb();
    const who = visitor();
    await chargePerson(db, who, DAY, 0.1);
    await chargePerson(db, who, DAY, -0.5);
    expect((await usageStatus(db, who, DAY)).spentUsd).toBe(0);

    const { user: admin } = await makeUser(
      db,
      'admin-spend@example.com',
      'admin',
    );
    const asAdmin: Identity = { kind: 'user', user: admin, ipHash: 'y' };
    await chargePerson(db, asAdmin, DAY, 100);
    expect(await usageStatus(db, asAdmin, DAY)).toMatchObject({
      budgetUsd: null,
      spentUsd: 0,
    });
  });
});
