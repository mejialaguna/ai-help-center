import { and, eq, lt, or, isNotNull } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import {
  accountRequests,
  authSessions,
  events,
  loginTokens,
  usageDaily,
} from '@/lib/db/schema';
import { utcDay } from '@/lib/usage';

const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 60 * 60 * 1000;

const holder = globalThis as { __lastCleanup?: number };

/**
 * Deletes what the site no longer needs: denied requests after 30 days (the
 * request form says so), used or expired links and sessions, old counters,
 * and events after 90 days. It runs at most once an hour per process.
 */
export async function cleanupIfDue(
  db: Db,
  now: Date = new Date(),
): Promise<boolean> {
  if (
    holder.__lastCleanup &&
    now.getTime() - holder.__lastCleanup < RUN_EVERY_MS
  ) {
    return false;
  }
  holder.__lastCleanup = now.getTime();
  const ago = (days: number): Date => new Date(now.getTime() - days * DAY_MS);

  await db
    .delete(accountRequests)
    .where(
      and(
        eq(accountRequests.status, 'denied'),
        lt(accountRequests.createdAt, ago(30)),
      ),
    );
  await db
    .delete(loginTokens)
    .where(or(lt(loginTokens.expiresAt, now), isNotNull(loginTokens.usedAt)));
  await db.delete(authSessions).where(lt(authSessions.expiresAt, now));
  await db.delete(usageDaily).where(lt(usageDaily.day, utcDay(ago(7))));
  await db.delete(events).where(lt(events.at, ago(90)));
  return true;
}
