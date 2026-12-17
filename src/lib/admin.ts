import { and, desc, eq } from 'drizzle-orm';

import { createLoginToken, findUserBySession, signInUrl } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { parseCookies, SESSION_COOKIE } from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import { accountRequests, users } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { tokenSchema } from '@/lib/validation';

/** The signed-in admin, or null. Works from a request's Cookie header. */
export async function adminFromCookieHeader(
  db: Db,
  cookieHeader: string | null,
): Promise<User | null> {
  const token = tokenSchema.safeParse(
    parseCookies(cookieHeader)[SESSION_COOKIE],
  );
  if (!token.success) {
    return null;
  }
  const user = await findUserBySession(db, token.data);
  return user?.role === 'admin' ? user : null;
}

export interface AccountRequestRow {
  id: string;
  email: string;
  status: 'pending' | 'approved' | 'denied';
  createdAt: Date;
  decidedAt: Date | null;
}

export async function listAccountRequests(
  db: Db,
): Promise<AccountRequestRow[]> {
  return db
    .select({
      id: accountRequests.id,
      email: accountRequests.email,
      status: accountRequests.status,
      createdAt: accountRequests.createdAt,
      decidedAt: accountRequests.decidedAt,
    })
    .from(accountRequests)
    .orderBy(desc(accountRequests.createdAt))
    .limit(200);
}

export type DecisionResult =
  | {
      ok: true;
      status: 'approved' | 'denied';
      emailed: boolean;
      inviteUrl?: string;
    }
  | { ok: false; reason: 'not_found' | 'already_decided' };

/**
 * Approves or denies a pending request. Approving creates the user and an
 * invite link, and emails it. When email is not set up, the link comes back
 * so the admin can send it by hand.
 */
export async function decideRequest(
  db: Db,
  admin: User,
  id: string,
  action: 'approve' | 'deny',
): Promise<DecisionResult> {
  const status = action === 'approve' ? 'approved' : 'denied';
  // Only a pending request changes, in one statement, so two admins cannot
  // both decide the same request.
  const [request] = await db
    .update(accountRequests)
    .set({ status, decidedAt: new Date(), decidedBy: admin.id })
    .where(
      and(eq(accountRequests.id, id), eq(accountRequests.status, 'pending')),
    )
    .returning({ email: accountRequests.email });
  if (!request) {
    const [existing] = await db
      .select({ id: accountRequests.id })
      .from(accountRequests)
      .where(eq(accountRequests.id, id));
    return { ok: false, reason: existing ? 'already_decided' : 'not_found' };
  }
  try {
    return await finish(db, request.email, status);
  } catch (error) {
    // The user or the invite was not created. Put the request back, so the
    // admin can try again instead of seeing it stuck as approved. (Neon over
    // HTTP has no multi-statement transactions, so this undoes it by hand.)
    await db
      .update(accountRequests)
      .set({ status: 'pending', decidedAt: null, decidedBy: null })
      .where(eq(accountRequests.id, id))
      .catch(() => undefined);
    throw error;
  }
}

async function finish(
  db: Db,
  email: string,
  status: 'approved' | 'denied',
): Promise<DecisionResult> {
  if (status === 'denied') {
    return { ok: true, status, emailed: false };
  }
  await db.insert(users).values({ email, role: 'user' }).onConflictDoNothing();
  const inviteUrl = signInUrl(await createLoginToken(db, email, 'invite'));
  const result = await sendEmail({
    to: email,
    subject: 'Your AI Help Center account is ready',
    text: `Your account request was approved.\n\nSign in here:\n\n${inviteUrl}\n\nThe link works once, within 7 days. After that, ask for a new sign-in link on the sign-in page.`,
  });
  return result.sent
    ? { ok: true, status, emailed: true }
    : { ok: true, status, emailed: false, inviteUrl };
}
