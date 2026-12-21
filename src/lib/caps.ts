import { env } from '@/env';
import type { UsageInfo } from '@/lib/ai/types';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { addTo, peek, spentOn } from '@/lib/usage';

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

async function addToAll(
  db: Db,
  keys: string[],
  day: string,
  amount: number,
): Promise<number> {
  const values = await Promise.all(
    keys.map((key) => addTo(db, key, day, amount)),
  );
  return Math.max(0, ...values);
}

/**
 * Counts one AI request, holds `holdUsd` (the most the call can cost)
 * against the person's allowance, and says whether it may run. Each click
 * counts, cached answers too: that is easy to explain to a visitor.
 *
 * Both counters go up first and are checked after, each in one statement,
 * so requests at the same moment see each other: two cannot both pass on
 * the last free request, or on the last of the allowance. A refused request
 * takes its hold and its count back. The allowance can still go over by the
 * difference between a call's hold and its real cost, which is known only
 * after it runs. `heldUsd` is what the caller must correct or give back.
 */
export async function consumeAiRequest(
  db: Db,
  identity: Identity,
  day: string,
  holdUsd = 0,
): Promise<{ allowed: boolean; usage: UsageStatus; heldUsd: number }> {
  const caps = capsFor(identity);
  const holdMicro =
    caps.budgetMicro === null ? 0 : Math.max(0, Math.round(holdUsd * MICRO));
  const spentBefore =
    holdMicro > 0
      ? (await addToAll(db, caps.spendKeys, day, holdMicro)) - holdMicro
      : await highest(db, caps.spendKeys, day);
  const giveBack = async (): Promise<void> => {
    if (holdMicro > 0) {
      await addToAll(db, caps.spendKeys, day, -holdMicro);
    }
  };

  if (caps.budgetMicro !== null && spentBefore >= caps.budgetMicro) {
    await giveBack();
    const used = await highest(db, caps.countKeys, day);
    return {
      allowed: false,
      usage: status(identity, caps, used, spentBefore, 'budget'),
      heldUsd: 0,
    };
  }

  const used = await addToAll(db, caps.countKeys, day, 1);
  const allowed = caps.limit === null || used <= caps.limit;
  if (!allowed) {
    await giveBack();
  }
  return {
    allowed,
    usage: status(
      identity,
      caps,
      Math.min(used, caps.limit ?? used),
      spentBefore,
      allowed ? undefined : 'requests',
    ),
    heldUsd: allowed ? holdMicro / MICRO : 0,
  };
}

/**
 * Holds `holdUsd` against the person's dollar allowance, with no request
 * counted: for small background calls, such as the teacher suggestion while
 * a learner types, that must not use up their lessons. Same steps as
 * consumeAiRequest: the hold goes up first and is checked after, in one
 * statement each, and a refused hold is given back. `heldUsd` is what the
 * caller must correct with chargePerson. Admins have no allowance.
 */
export async function holdPersonSpend(
  db: Db,
  identity: Identity,
  day: string,
  holdUsd: number,
): Promise<{ allowed: boolean; heldUsd: number }> {
  const caps = capsFor(identity);
  if (caps.budgetMicro === null) {
    return { allowed: true, heldUsd: 0 };
  }
  const holdMicro = Math.max(0, Math.round(holdUsd * MICRO));
  const spentBefore =
    (await addToAll(db, caps.spendKeys, day, holdMicro)) - holdMicro;
  if (spentBefore >= caps.budgetMicro) {
    await addToAll(db, caps.spendKeys, day, -holdMicro);
    return { allowed: false, heldUsd: 0 };
  }
  return { allowed: true, heldUsd: holdMicro / MICRO };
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

/**
 * Admins keep the AI model past the site's daily budget, up to this many
 * times it. A stolen admin cookie still meets a stopping point.
 */
export const ADMIN_BUDGET_MULTIPLE = 10;

/**
 * True when today's AI spend for the whole site has reached the budget, or
 * `multiple` times it.
 */
export async function budgetReached(
  db: Db,
  day: string,
  multiple = 1,
): Promise<boolean> {
  return (await spentOn(db, day)) >= env.DAILY_BUDGET_USD * multiple;
}
