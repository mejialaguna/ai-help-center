import { createHash } from 'node:crypto';

import type { Db } from '@/lib/db/client';
import { decrement, increment, utcDay } from '@/lib/usage';

/**
 * Wrong passwords allowed per day for one username from one network. Most
 * guessing stops here, and a stranger on another network cannot lock the
 * real user out with it.
 */
export const FAILURES_PER_USERNAME_AND_NETWORK = 10;
/** Wrong passwords allowed per day for one username from all networks. */
export const FAILURES_PER_USERNAME = 50;
/** Wrong current passwords allowed per day on Change password. */
export const FAILURES_PER_PASSWORD_CHANGE = 10;

export const LOCKED =
  'Too many wrong passwords today. Try again tomorrow, or ask the admin to reset your password.';

/** A counter key. Hashed, so the counter table lists no usernames. */
export function counterKey(prefix: string, ...parts: string[]): string {
  const digest = createHash('sha256')
    .update(parts.join('\n'))
    .digest('hex')
    .slice(0, 32);
  return `${prefix}:${digest}`;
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
