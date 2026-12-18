import { and, eq, sql } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import { spendDaily, usageDaily } from '@/lib/db/schema';

/** The UTC day, as Postgres `date` text: 2026-12-17. */
export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Adds to a counter (never below zero) and returns the new count. One
 * statement, so two requests at the same moment cannot both read the old
 * count.
 */
export async function addTo(
  db: Db,
  key: string,
  day: string,
  amount: number,
): Promise<number> {
  const [row] = await db
    .insert(usageDaily)
    .values({ key, day, count: Math.max(amount, 0) })
    .onConflictDoUpdate({
      target: [usageDaily.key, usageDaily.day],
      set: { count: sql`greatest(${usageDaily.count} + ${amount}, 0)` },
    })
    .returning({ count: usageDaily.count });
  return row?.count ?? Math.max(amount, 0);
}

/** Adds one to a counter and returns the new count. */
export function increment(db: Db, key: string, day: string): Promise<number> {
  return addTo(db, key, day, 1);
}

/**
 * Takes one back from a counter, never below zero. Undoes a count that
 * turned out not to be a failure.
 */
export async function decrement(
  db: Db,
  key: string,
  day: string,
): Promise<void> {
  await db
    .update(usageDaily)
    .set({ count: sql`greatest(${usageDaily.count} - 1, 0)` })
    .where(and(eq(usageDaily.key, key), eq(usageDaily.day, day)));
}

export async function peek(db: Db, key: string, day: string): Promise<number> {
  const [row] = await db
    .select({ count: usageDaily.count })
    .from(usageDaily)
    .where(and(eq(usageDaily.key, key), eq(usageDaily.day, day)));
  return row?.count ?? 0;
}

/** Adds to (or, with a negative amount, takes from) today's spend. */
export async function addSpend(
  db: Db,
  day: string,
  usd: number,
): Promise<void> {
  // Negative corrects a reservation down to the real cost.
  const micro = Math.round(usd * 1_000_000);
  if (micro === 0) {
    return;
  }
  await db
    .insert(spendDaily)
    .values({ day, microUsd: micro })
    .onConflictDoUpdate({
      target: spendDaily.day,
      set: { microUsd: sql`${spendDaily.microUsd} + ${micro}` },
    });
}

export async function spentOn(db: Db, day: string): Promise<number> {
  const [row] = await db
    .select({ microUsd: spendDaily.microUsd })
    .from(spendDaily)
    .where(eq(spendDaily.day, day));
  return (row?.microUsd ?? 0) / 1_000_000;
}
