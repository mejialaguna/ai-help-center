import { createHash } from 'node:crypto';

import type { Db } from '@/lib/db/client';
import { decrement, increment, utcDay } from '@/lib/usage';

/** Wrong passwords allowed per username per day: stops guessing one account. */
export const FAILURES_PER_USERNAME = 10;

export const LOCKED =
  'Too many wrong passwords today. Try again tomorrow, or ask the admin to reset your password.';

/** The counter key for one username. A hash, so the table lists no usernames. */
export function usernameKey(username: string): string {
  return `login-user:${createHash('sha256').update(username).digest('hex').slice(0, 32)}`;
}

/**
 * Counts a password check before it runs, and says if it may run. Counting
 * first (one statement) means parallel guesses cannot all read a low count
 * and get past the limit together. Call `undo` when the password was right.
 */
export async function countAttempt(
  db: Db,
  limits: { key: string; max: number }[],
): Promise<{ allowed: boolean; undo: () => Promise<void> }> {
  const day = utcDay();
  const counts = await Promise.all(
    limits.map((limit) => increment(db, limit.key, day)),
  );
  return {
    allowed: counts.every((count, i) => count <= (limits[i]?.max ?? 0)),
    undo: async () => {
      await Promise.all(limits.map((limit) => decrement(db, limit.key, day)));
    },
  };
}
