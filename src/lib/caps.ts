import { env } from '@/env';
import type { UsageInfo } from '@/lib/ai/types';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { increment, peek, spentOn } from '@/lib/usage';

export type UsageStatus = UsageInfo;

function keysFor(identity: Identity): { keys: string[]; limit: number | null } {
  if (identity.kind === 'user') {
    return identity.user.role === 'admin'
      ? { keys: [], limit: null }
      : { keys: [`user:${identity.user.id}`], limit: env.USER_DAILY_LIMIT };
  }
  // A visitor is counted by cookie and by IP. Clearing cookies starts a new
  // cookie count, but the IP count goes on.
  return {
    keys: [`visitor:${identity.visitorId}`, `ip:${identity.ipHash}`],
    limit: env.ANON_DAILY_LIMIT,
  };
}

function kindOf(identity: Identity): UsageStatus['kind'] {
  if (identity.kind === 'visitor') {
    return 'visitor';
  }
  return identity.user.role === 'admin' ? 'admin' : 'user';
}

function status(
  identity: Identity,
  limit: number | null,
  used: number,
): UsageStatus {
  return {
    kind: kindOf(identity),
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
  };
}

export async function usageStatus(
  db: Db,
  identity: Identity,
  day: string,
): Promise<UsageStatus> {
  const { keys, limit } = keysFor(identity);
  const counts = await Promise.all(keys.map((key) => peek(db, key, day)));
  return status(identity, limit, Math.max(0, ...counts));
}

/**
 * Counts one AI request and says whether it may run. Each click counts,
 * cached answers too: that is easy to explain to a visitor. The counter goes
 * up first and is checked after, so two requests at once cannot both pass on
 * the last free request.
 */
export async function consumeAiRequest(
  db: Db,
  identity: Identity,
  day: string,
): Promise<{ allowed: boolean; usage: UsageStatus }> {
  const { keys, limit } = keysFor(identity);
  const counts = await Promise.all(keys.map((key) => increment(db, key, day)));
  const used = Math.max(0, ...counts);
  return {
    allowed: limit === null || used <= limit,
    usage: status(identity, limit, Math.min(used, limit ?? used)),
  };
}

/** True when today's AI spend for the whole site has reached the budget. */
export async function budgetReached(db: Db, day: string): Promise<boolean> {
  return (await spentOn(db, day)) >= env.DAILY_BUDGET_USD;
}
