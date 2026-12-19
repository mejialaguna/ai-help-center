import { cache } from 'react';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { findUserBySession } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { loginPath } from '@/lib/next-path';
import { tokenSchema } from '@/lib/validation';

/**
 * The signed-in user for a server page, or null. Cached for the request: a
 * page, its metadata and its sign-in check share one database lookup.
 */
export const currentUser = cache(async (): Promise<User | null> => {
  const token = tokenSchema.safeParse(
    (await cookies()).get(SESSION_COOKIE)?.value,
  );
  return token.success ? findUserBySession(await getDb(), token.data) : null;
});

/**
 * The signed-in user, for a page only an account may open (`path`, the
 * page itself). A visitor goes to sign in and comes back after; an account
 * on a temporary password first chooses its own.
 */
export async function requireUser(path: string): Promise<User> {
  const user = await currentUser();
  if (!user) {
    redirect(loginPath(path));
  }
  if (user.mustChangePassword) {
    redirect('/account/password');
  }
  return user;
}
