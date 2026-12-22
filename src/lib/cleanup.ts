import { and, eq, lt } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import {
  accountRequests,
  authSessions,
  events,
  helpSessions,
  rateLimits,
  uploadParts,
  usageDaily,
} from '@/lib/db/schema';
import { utcDay } from '@/lib/usage';

const DAY_MS = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 60 * 60 * 1000;
const UPLOAD_KEPT_MS = 60 * 60 * 1000;

const holder = globalThis as { __lastCleanup?: number };

/**
 * Deletes what the site no longer needs: denied requests after 30 days (the
 * request form says so), expired sign-in sessions, expired help sessions
 * (with their questions and answers), old counters, finished rate limit
 * windows, pieces of an upload that was never finished after an hour, and
 * events after 90 days. It runs at most once an hour per process.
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
  await db.delete(authSessions).where(lt(authSessions.expiresAt, now));
  await db.delete(helpSessions).where(lt(helpSessions.expiresAt, now));
  await db.delete(usageDaily).where(lt(usageDaily.day, utcDay(ago(7))));
  await db.delete(events).where(lt(events.at, ago(90)));
  await db.delete(rateLimits).where(lt(rateLimits.resetsAt, now));
  await db
    .delete(uploadParts)
    .where(lt(uploadParts.createdAt, new Date(now.getTime() - UPLOAD_KEPT_MS)));
  return true;
}
