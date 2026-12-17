import { count, eq } from 'drizzle-orm';

import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { accountRequests } from '@/lib/db/schema';
import { countEvents } from '@/lib/events';
import type { EventCount } from '@/lib/events';
import { spentOn, utcDay } from '@/lib/usage';

export interface StoredStats {
  counts: EventCount[];
  spentTodayUsd: number;
  budgetUsd: number;
  pendingRequests: number;
}

/**
 * Numbers from the database, which every server instance shares and a
 * restart keeps. Null when the database is not reachable: the dashboard
 * still shows the in-memory numbers.
 */
export async function loadStoredStats(
  now: Date = new Date(),
): Promise<StoredStats | null> {
  try {
    const db = await getDb();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const [counts, spentTodayUsd, [pending]] = await Promise.all([
      countEvents(db, since),
      spentOn(db, utcDay(now)),
      db
        .select({ value: count() })
        .from(accountRequests)
        .where(eq(accountRequests.status, 'pending')),
    ]);
    return {
      counts,
      spentTodayUsd,
      budgetUsd: env.DAILY_BUDGET_USD,
      pendingRequests: pending?.value ?? 0,
    };
  } catch (error) {
    // eslint-disable-next-line no-console -- server log; the page still renders
    console.error('Dashboard could not read the database', error);
    return null;
  }
}
