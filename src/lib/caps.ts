import { env } from '@/env';
import type { UsageInfo } from '@/lib/ai/types';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { addTo, increment, peek, spentOn } from '@/lib/usage';

export type UsageStatus = UsageInfo;

const MICRO = 1_000_000;

/**
 * Two caps per person and per UTC day: a count of AI requests and a dollar
 * allowance. Whichever is reached first stops them until midnight UTC.
 * Both are shared by every AI feature: help pages, demo articles, and Learn.
 */
interface Caps {
  /** Request counters. A visitor is counted by cookie and by IP. */
  countKeys: string[];
  /** Spend counters, in millionths of a dollar. Same people as countKeys. */
  spendKeys: string[];
  limit: number | null;
  budgetMicro: number | null;
}

function capsFor(identity: Identity): Caps {
  if (identity.kind === 'user') {
    if (identity.user.role === 'admin') {
      return { countKeys: [], spendKeys: [], limit: null, budgetMicro: null };
    }
    const id = identity.user.id;
    return {
      countKeys: [`user:${id}`],
      spendKeys: [`spend:user:${id}`],
      limit: env.USER_DAILY_LIMIT,
      // An admin can set this user's allowance; it applies from the next
      // request, so raising it mid-day refills the day at once.
      budgetMicro:
        identity.user.dailyBudgetMicroUsd ??
        Math.round(env.USER_DAILY_BUDGET_USD * MICRO),
    };
  }
  // Clearing cookies starts a new cookie count, but the IP count goes on.
  return {
    countKeys: [`visitor:${identity.visitorId}`, `ip:${identity.ipHash}`],
    spendKeys: [
      `spend:visitor:${identity.visitorId}`,
      `spend:ip:${identity.ipHash}`,
    ],
    limit: env.ANON_DAILY_LIMIT,
    budgetMicro: Math.round(env.ANON_DAILY_BUDGET_USD * MICRO),
  };
}

function kindOf(identity: Identity): UsageStatus['kind'] {
  if (identity.kind === 'visitor') {
    return 'visitor';
  }
  return identity.user.role === 'admin' ? 'admin' : 'user';
}

async function highest(db: Db, keys: string[], day: string): Promise<number> {
  const values = await Promise.all(keys.map((key) => peek(db, key, day)));
  return Math.max(0, ...values);
}

function status(
  identity: Identity,
  caps: Caps,
  used: number,
  spentMicro: number,
  reached?: UsageStatus['reached'],
): UsageStatus {
  const { limit, budgetMicro } = caps;
  return {
    kind: kindOf(identity),
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    budgetUsd: budgetMicro === null ? null : budgetMicro / MICRO,
    spentUsd: spentMicro / MICRO,
    budgetRemainingUsd:
      budgetMicro === null
        ? null
        : Math.max(0, budgetMicro - spentMicro) / MICRO,
    ...(reached ? { reached } : {}),
  };
}

export async function usageStatus(
  db: Db,
  identity: Identity,
  day: string,
): Promise<UsageStatus> {
  const caps = capsFor(identity);
  const [used, spent] = await Promise.all([
    highest(db, caps.countKeys, day),
    highest(db, caps.spendKeys, day),
  ]);
  return status(identity, caps, used, spent);
}

/**
 * Counts one AI request and says whether it may run. Each click counts,
 * cached answers too: that is easy to explain to a visitor.
 *
 * The allowance is checked first: someone with no money left is refused
 * and their request count stays as it was. The allowance can go over by
 * the cost of the last request, since a request's cost is known only after
 * it runs. The request counter goes up first and is checked after, so two
 * requests at once cannot both pass on the last free request.
 */
export async function consumeAiRequest(
  db: Db,
  identity: Identity,
  day: string,
): Promise<{ allowed: boolean; usage: UsageStatus }> {
  const caps = capsFor(identity);
  const spent = await highest(db, caps.spendKeys, day);
  if (caps.budgetMicro !== null && spent >= caps.budgetMicro) {
    const used = await highest(db, caps.countKeys, day);
    return {
      allowed: false,
      usage: status(identity, caps, used, spent, 'budget'),
    };
  }

  const counts = await Promise.all(
    caps.countKeys.map((key) => increment(db, key, day)),
  );
  const used = Math.max(0, ...counts);
  const allowed = caps.limit === null || used <= caps.limit;
  return {
    allowed,
    usage: status(
      identity,
      caps,
      Math.min(used, caps.limit ?? used),
      spent,
      allowed ? undefined : 'requests',
    ),
  };
}

/**
 * Adds to (or, with a negative amount, takes from) what this person spent
 * today, never below zero. Admins are not counted.
 */
export async function chargePerson(
  db: Db,
  identity: Identity,
  day: string,
  usd: number,
): Promise<void> {
  const micro = Math.round(usd * MICRO);
  if (micro === 0) {
    return;
  }
  await Promise.all(
    capsFor(identity).spendKeys.map((key) => addTo(db, key, day, micro)),
  );
}

/** True when today's AI spend for the whole site has reached the budget. */
export async function budgetReached(db: Db, day: string): Promise<boolean> {
  return (await spentOn(db, day)) >= env.DAILY_BUDGET_USD;
}
