import { and, desc, eq, sql } from 'drizzle-orm';

import { env } from '@/env';
import {
  findUserBySession,
  issueTemporaryPassword,
  TEMPORARY_PASSWORD_DAYS,
} from '@/lib/auth';
import type { Credentials, User } from '@/lib/auth';
import { parseCookies, SESSION_COOKIE } from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import {
  accountRequests,
  authSessions,
  usageDaily,
  users,
} from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import type { TextCap, UploadCap } from '@/lib/sources/limits';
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
  // An admin on a temporary password must set a real one first.
  return user?.role === 'admin' && !user.mustChangePassword ? user : null;
}

export interface AccountRequestRow {
  id: string;
  email: string;
  kind: 'seat' | 'reset';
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
      kind: accountRequests.kind,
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
      /** For an approval: shown once to the admin, who sends them on. */
      credentials?: Credentials;
    }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'already_decided'
        /** A seat for an email that has an account, or a reset for one that has none. */
        | 'account_mismatch'
        /** A reset for an admin account: use `npm run admin:create`. */
        | 'admin_protected';
    };

/**
 * Approves or denies a pending request. Approving a seat creates the account
 * with a username and a temporary password; approving a reset gives the
 * existing account a new temporary password and ends its sessions. The admin
 * sees the credentials once, to send to the person; when email is set up,
 * they are also emailed. Denying emails the person that the answer is no.
 */
export async function decideRequest(
  db: Db,
  admin: User,
  id: string,
  action: 'approve' | 'deny',
): Promise<DecisionResult> {
  const status = action === 'approve' ? 'approved' : 'denied';
  if (action === 'approve') {
    // The account may have changed since the request was filed. A stale seat
    // request must not reset a live account, a reset must not create one,
    // and no admin password is handed out here.
    const refusal = await approvalRefusal(db, id);
    if (refusal) {
      return { ok: false, reason: refusal };
    }
  }
  // Only a pending request changes, in one statement, so two admins cannot
  // both decide the same request.
  const [request] = await db
    .update(accountRequests)
    .set({ status, decidedAt: new Date(), decidedBy: admin.id })
    .where(
      and(eq(accountRequests.id, id), eq(accountRequests.status, 'pending')),
    )
    .returning({ email: accountRequests.email, kind: accountRequests.kind });
  if (!request) {
    const [existing] = await db
      .select({ id: accountRequests.id })
      .from(accountRequests)
      .where(eq(accountRequests.id, id));
    return { ok: false, reason: existing ? 'already_decided' : 'not_found' };
  }
  if (status === 'denied') {
    return {
      ok: true,
      status,
      emailed: await emailDenial(request.email, request.kind),
    };
  }
  try {
    const credentials = await issueTemporaryPassword(db, request.email);
    const emailed = await emailCredentials(
      request.email,
      credentials,
      request.kind,
    );
    return { ok: true, status, emailed, credentials };
  } catch (error) {
    // The account was not created. Put the request back, so the admin can
    // try again instead of seeing it stuck as approved. (Neon over HTTP has
    // no multi-statement transactions, so this undoes it by hand.)
    await db
      .update(accountRequests)
      .set({ status: 'pending', decidedAt: null, decidedBy: null })
      .where(eq(accountRequests.id, id))
      .catch(() => undefined);
    throw error;
  }
}

async function approvalRefusal(
  db: Db,
  id: string,
): Promise<'account_mismatch' | 'admin_protected' | null> {
  const [request] = await db
    .select({ email: accountRequests.email, kind: accountRequests.kind })
    .from(accountRequests)
    .where(
      and(eq(accountRequests.id, id), eq(accountRequests.status, 'pending')),
    );
  if (!request) {
    // Not found or already decided: the update below reports which.
    return null;
  }
  const [account] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.email, request.email));
  if (request.kind === 'seat') {
    return account ? 'account_mismatch' : null;
  }
  if (!account) {
    return 'account_mismatch';
  }
  return account.role === 'admin' ? 'admin_protected' : null;
}

export function loginUrl(): string {
  const url = new URL('/login', env.NEXT_PUBLIC_APP_URL);
  if (env.NODE_ENV === 'production' && url.hostname === 'localhost') {
    // Every email would point at the reader's own computer.
    throw new Error('Set NEXT_PUBLIC_APP_URL to the public site address.');
  }
  return url.toString();
}

const EMAIL_OPENING = {
  seat: 'Your request for a seat was approved.',
  reset: 'Your request for a new password was approved.',
  admin: 'An admin reset your password.',
} as const;

async function emailCredentials(
  email: string,
  credentials: Credentials,
  reason: keyof typeof EMAIL_OPENING,
): Promise<boolean> {
  const result = await sendEmail({
    to: email,
    subject: 'Your AI Help Center account',
    text: [
      EMAIL_OPENING[reason],
      '',
      `Sign in at ${loginUrl()}`,
      `Username: ${credentials.username}`,
      `Temporary password: ${credentials.temporaryPassword}`,
      '',
      `The temporary password works for ${TEMPORARY_PASSWORD_DAYS} days. When you sign in, you will choose your own password right away.`,
    ].join('\n'),
  });
  return result.sent;
}

const DENIAL_OPENING = {
  seat: 'Your request for a seat was not approved.',
  reset: 'Your request for a new password was not approved.',
} as const;

/** Tells the person their request was denied. No reason is given. */
async function emailDenial(
  email: string,
  kind: keyof typeof DENIAL_OPENING,
): Promise<boolean> {
  const result = await sendEmail({
    to: email,
    subject: 'Your AI Help Center request',
    text: [
      DENIAL_OPENING[kind],
      '',
      'If you think this is a mistake, you can send a new request later.',
    ].join('\n'),
  });
  return result.sent;
}

export interface UserRow {
  id: string;
  username: string | null;
  email: string;
  role: 'user' | 'admin';
  mustChangePassword: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
  /** The daily AI allowance in force: the admin's, or the default. */
  dailyBudgetUsd: number;
  /** True when an admin set this user's allowance. */
  customBudget: boolean;
  /** AI spend so far on `day`, against the allowance. */
  spentTodayUsd: number;
  /** False: this user has no upload cap. */
  uploadCapped: boolean;
  /** The caps an admin set for this user. Null: the default. */
  uploadMaxBytes: number | null;
  uploadMaxChars: number | null;
  /** The longest text they can type in each place. Null: the default. */
  questionMaxChars: number | null;
  subjectMaxChars: number | null;
  followupMaxChars: number | null;
}

const MICRO = 1_000_000;

/** Every user, with their allowance and what they spent on `day`. */
export async function listUsers(db: Db, day: string): Promise<UserRow[]> {
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
      deactivatedAt: users.deactivatedAt,
      createdAt: users.createdAt,
      dailyBudgetMicroUsd: users.dailyBudgetMicroUsd,
      uploadCapped: users.uploadCapped,
      uploadMaxBytes: users.uploadMaxBytes,
      uploadMaxChars: users.uploadMaxChars,
      questionMaxChars: users.questionMaxChars,
      subjectMaxChars: users.subjectMaxChars,
      followupMaxChars: users.followupMaxChars,
      spentMicroUsd: usageDaily.count,
    })
    .from(users)
    // The spend counter that src/lib/caps.ts keeps for each user.
    .leftJoin(
      usageDaily,
      and(
        eq(usageDaily.key, sql`'spend:user:' || ${users.id}`),
        eq(usageDaily.day, day),
      ),
    )
    .orderBy(desc(users.createdAt))
    .limit(500);
  return rows.map(({ dailyBudgetMicroUsd, spentMicroUsd, ...row }) => ({
    ...row,
    dailyBudgetUsd:
      dailyBudgetMicroUsd === null
        ? env.USER_DAILY_BUDGET_USD
        : dailyBudgetMicroUsd / MICRO,
    customBudget: dailyBudgetMicroUsd !== null,
    spentTodayUsd: (spentMicroUsd ?? 0) / MICRO,
  }));
}

/** The most an admin can give one user per day. A typo guard, not a policy. */
export const MAX_DAILY_BUDGET_USD = 1000;

/**
 * Sets one user's daily AI allowance; null goes back to the default. It
 * applies from their next request, so raising it refills today at once.
 * Admins have no allowance to set.
 */
export async function setDailyBudget(
  db: Db,
  userId: string,
  usd: number | null,
): Promise<SeatChangeResult> {
  const [user] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) {
    return 'not_found';
  }
  if (user.role === 'admin') {
    return 'admin_protected';
  }
  await db
    .update(users)
    .set({ dailyBudgetMicroUsd: usd === null ? null : Math.round(usd * MICRO) })
    .where(eq(users.id, userId));
  return 'ok';
}

/**
 * Sets one account's file upload cap, from its next upload. The route has
 * checked the sizes. Admin accounts have one too: unlike the seat or the
 * password, it cannot lock anyone out.
 */
export async function setUploadCap(
  db: Db,
  userId: string,
  cap: UploadCap,
): Promise<SeatChangeResult> {
  const changed = await db
    .update(users)
    .set({
      uploadCapped: cap.uploadCapped,
      uploadMaxBytes: cap.uploadMaxBytes,
      uploadMaxChars: cap.uploadMaxChars,
    })
    .where(eq(users.id, userId))
    .returning({ id: users.id });
  return changed.length > 0 ? 'ok' : 'not_found';
}

/**
 * Sets the longest text one account can type in each place, from its next
 * request. The route has checked the numbers. Admin accounts have it too, as
 * for the upload cap.
 */
export async function setTextCap(
  db: Db,
  userId: string,
  cap: TextCap,
): Promise<SeatChangeResult> {
  const changed = await db
    .update(users)
    .set({
      questionMaxChars: cap.questionMaxChars,
      subjectMaxChars: cap.subjectMaxChars,
      followupMaxChars: cap.followupMaxChars,
    })
    .where(eq(users.id, userId))
    .returning({ id: users.id });
  return changed.length > 0 ? 'ok' : 'not_found';
}

/**
 * A forgotten password: a new temporary one, and every session ends. Admin
 * accounts are protected: one admin cannot take over another's account.
 */
export async function resetUserPassword(
  db: Db,
  userId: string,
): Promise<
  | { credentials: Credentials; emailed: boolean }
  | 'not_found'
  | 'admin_protected'
> {
  const [user] = await db
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  if (!user) {
    return 'not_found';
  }
  if (user.role === 'admin') {
    return 'admin_protected';
  }
  const credentials = await issueTemporaryPassword(db, user.email);
  return {
    credentials,
    emailed: await emailCredentials(user.email, credentials, 'admin'),
  };
}

export type SeatChangeResult = 'ok' | 'not_found' | 'admin_protected';

async function targetRole(
  db: Db,
  userId: string,
): Promise<{ email: string; role: 'user' | 'admin' } | undefined> {
  const [row] = await db
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(eq(users.id, userId));
  return row;
}

/**
 * Activates or deactivates a user's seat. Deactivating ends every session at
 * once, and the sign-in route refuses the account. Admin accounts are
 * protected: they cannot be deactivated.
 */
export async function setSeatActive(
  db: Db,
  userId: string,
  active: boolean,
): Promise<SeatChangeResult> {
  const target = await targetRole(db, userId);
  if (!target) {
    return 'not_found';
  }
  if (target.role === 'admin') {
    return 'admin_protected';
  }
  await db
    .update(users)
    .set({ deactivatedAt: active ? null : new Date() })
    .where(and(eq(users.id, userId), eq(users.role, 'user')));
  if (!active) {
    await db.delete(authSessions).where(eq(authSessions.userId, userId));
  }
  return 'ok';
}

/**
 * Deletes a user for good: the account, its sessions (by cascade), and every
 * seat or reset request from its email, so no trace of the address stays.
 * Admin accounts are protected: they cannot be deleted.
 */
export async function deleteUser(
  db: Db,
  userId: string,
): Promise<SeatChangeResult> {
  const target = await targetRole(db, userId);
  if (!target) {
    return 'not_found';
  }
  if (target.role === 'admin') {
    return 'admin_protected';
  }
  await db
    .delete(users)
    .where(and(eq(users.id, userId), eq(users.role, 'user')));
  await db
    .delete(accountRequests)
    .where(eq(accountRequests.email, target.email));
  return 'ok';
}
