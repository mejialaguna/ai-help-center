import { cookies } from 'next/headers';

import { findUserBySession } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { tokenSchema } from '@/lib/validation';

/** The signed-in user for a server page, or null. */
export async function currentUser(): Promise<User | null> {
  const token = tokenSchema.safeParse(
    (await cookies()).get(SESSION_COOKIE)?.value,
  );
  return token.success ? findUserBySession(await getDb(), token.data) : null;
}
