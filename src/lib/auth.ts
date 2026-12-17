import { and, eq, gt, isNull } from 'drizzle-orm';

import { env } from '@/env';
import type { Db } from '@/lib/db/client';
import { authSessions, loginTokens, users } from '@/lib/db/schema';
import { hashToken, newToken } from '@/lib/security/tokens';

export interface User {
  id: string;
  email: string;
  role: 'user' | 'admin';
}

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
/** A sign-in link someone asked for. Short, because it was just sent. */
export const LOGIN_LINK_TTL_MS = 15 * 60 * 1000;
/** The link in an approval email. Longer: the person may not read it at once. */
export const INVITE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function isAdminEmail(email: string): boolean {
  return env.ADMIN_EMAILS.includes(email.toLowerCase());
}

export async function findUserByEmail(
  db: Db,
  email: string,
): Promise<User | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.email, email));
  return row ?? null;
}

export async function findUserBySession(
  db: Db,
  token: string,
): Promise<User | null> {
  const [row] = await db
    .select({ id: users.id, email: users.email, role: users.role })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(
      and(
        eq(authSessions.tokenHash, hashToken(token)),
        gt(authSessions.expiresAt, new Date()),
      ),
    );
  return row ?? null;
}

export async function createAuthSession(
  db: Db,
  userId: string,
): Promise<string> {
  const token = newToken();
  await db.insert(authSessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  });
  return token;
}

export async function deleteAuthSession(db: Db, token: string): Promise<void> {
  await db
    .delete(authSessions)
    .where(eq(authSessions.tokenHash, hashToken(token)));
}

export async function createLoginToken(
  db: Db,
  email: string,
  purpose: 'invite' | 'login',
): Promise<string> {
  const token = newToken();
  const ttl = purpose === 'invite' ? INVITE_LINK_TTL_MS : LOGIN_LINK_TTL_MS;
  await db.insert(loginTokens).values({
    tokenHash: hashToken(token),
    email,
    purpose,
    expiresAt: new Date(Date.now() + ttl),
  });
  return token;
}

export function signInUrl(token: string): string {
  const base = new URL(env.NEXT_PUBLIC_APP_URL);
  if (env.NODE_ENV === 'production' && base.hostname === 'localhost') {
    // Every emailed link would point at the reader's own computer.
    throw new Error('Set NEXT_PUBLIC_APP_URL to the public site address.');
  }
  return new URL(`/auth/verify?token=${token}`, base).toString();
}

/**
 * Uses a sign-in link and returns who it signs in. One UPDATE marks it used
 * only if it is unused and unexpired, so a link works once even when two
 * requests race.
 */
export async function redeemLoginToken(
  db: Db,
  token: string,
): Promise<User | null> {
  const [link] = await db
    .update(loginTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(loginTokens.tokenHash, hashToken(token)),
        isNull(loginTokens.usedAt),
        gt(loginTokens.expiresAt, new Date()),
      ),
    )
    .returning({ email: loginTokens.email, purpose: loginTokens.purpose });
  if (!link) {
    return null;
  }

  const existing = await findUserByEmail(db, link.email);
  if (existing) {
    // ADMIN_EMAILS decides who is an admin, at every sign-in: removing an
    // email from it takes the role away, and adding one gives it.
    const role = isAdminEmail(link.email) ? 'admin' : 'user';
    if (existing.role !== role) {
      await db.update(users).set({ role }).where(eq(users.id, existing.id));
      return { ...existing, role };
    }
    return existing;
  }
  // A login link goes only to existing users and admins (see
  // requestLoginLink), so a new user here is an invite or an admin.
  if (link.purpose === 'login' && !isAdminEmail(link.email)) {
    return null;
  }
  const [created] = await db
    .insert(users)
    .values({
      email: link.email,
      role: isAdminEmail(link.email) ? 'admin' : 'user',
    })
    .onConflictDoNothing()
    .returning({ id: users.id, email: users.email, role: users.role });
  return created ?? (await findUserByEmail(db, link.email));
}

/**
 * Creates a sign-in link if this email may sign in: an existing user or an
 * admin. Returns null otherwise. The caller answers the same either way, so
 * the form does not tell a stranger which emails have accounts.
 */
export async function loginLinkFor(
  db: Db,
  email: string,
): Promise<string | null> {
  const user = await findUserByEmail(db, email);
  if (!user && !isAdminEmail(email)) {
    return null;
  }
  return signInUrl(await createLoginToken(db, email, 'login'));
}
