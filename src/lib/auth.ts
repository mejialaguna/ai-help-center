import { randomBytes } from 'node:crypto';

import { and, eq, gt, isNull, ne } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import { authSessions, users } from '@/lib/db/schema';
import {
  decoyHash,
  hashPassword,
  needsRehash,
  temporaryPassword,
  verifyPassword,
} from '@/lib/security/password';
import { hashToken, newToken } from '@/lib/security/tokens';

export interface User {
  id: string;
  email: string;
  username: string | null;
  role: 'user' | 'admin';
  /** Signed in with a temporary password that must be changed first. */
  mustChangePassword: boolean;
  /** Daily AI allowance in millionths of a dollar. Null: the default. */
  dailyBudgetMicroUsd: number | null;
  /** The file upload cap: see `uploadLimitsOf`. */
  uploadCapped: boolean;
  uploadMaxBytes: number | null;
  uploadMaxChars: number | null;
  /** The longest text they can type in each place: see `textLimitsOf`. */
  questionMaxChars: number | null;
  subjectMaxChars: number | null;
  followupMaxChars: number | null;
}

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

/** How long a temporary password works before the admin must issue a new one. */
export const TEMPORARY_PASSWORD_DAYS = 7;

function temporaryPasswordExpiry(): Date {
  return new Date(Date.now() + TEMPORARY_PASSWORD_DAYS * 24 * 60 * 60 * 1000);
}

const userColumns = {
  id: users.id,
  email: users.email,
  username: users.username,
  role: users.role,
  mustChangePassword: users.mustChangePassword,
  dailyBudgetMicroUsd: users.dailyBudgetMicroUsd,
  uploadCapped: users.uploadCapped,
  uploadMaxBytes: users.uploadMaxBytes,
  uploadMaxChars: users.uploadMaxChars,
  questionMaxChars: users.questionMaxChars,
  subjectMaxChars: users.subjectMaxChars,
  followupMaxChars: users.followupMaxChars,
};

export async function findUserByEmail(
  db: Db,
  email: string,
): Promise<User | null> {
  const [row] = await db
    .select(userColumns)
    .from(users)
    .where(eq(users.email, email));
  return row ?? null;
}

export async function findUserBySession(
  db: Db,
  token: string,
): Promise<User | null> {
  const [row] = await db
    .select(userColumns)
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(
      and(
        eq(authSessions.tokenHash, hashToken(token)),
        gt(authSessions.expiresAt, new Date()),
        // Deactivating ends every session; this also covers one made in
        // the same moment.
        isNull(users.deactivatedAt),
      ),
    );
  return row ?? null;
}

/**
 * Whether the account is on a temporary password that has expired. Checked
 * only after the right password, so a stranger learns nothing from it.
 */
export async function isTemporaryPasswordExpired(
  db: Db,
  userId: string,
): Promise<boolean> {
  const [row] = await db
    .select({
      mustChangePassword: users.mustChangePassword,
      expiresAt: users.temporaryPasswordExpiresAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  return Boolean(
    row?.mustChangePassword && row.expiresAt && row.expiresAt <= new Date(),
  );
}

/** Whether an admin deactivated this account's seat. */
export async function isDeactivated(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ deactivatedAt: users.deactivatedAt })
    .from(users)
    .where(eq(users.id, userId));
  return Boolean(row?.deactivatedAt);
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

/** A free username from the start of the email: ana.lopez@x.com → ana.lopez. */
async function freeUsername(db: Db, email: string): Promise<string> {
  const base =
    (email.split('@')[0] ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 20) || 'user';
  const padded = base.length >= 3 ? base : `${base}user`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate =
      attempt === 0
        ? padded
        : `${padded}${Math.floor(10 + Math.random() * 90)}`;
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, candidate));
    if (!taken) {
      return candidate;
    }
  }
  return `${padded}-${randomBytes(3).toString('hex')}`;
}

export interface Credentials {
  username: string;
  /** Shown once to the admin. The database keeps only its hash. */
  temporaryPassword: string;
}

/**
 * Creates the account for an approved email, or resets an existing one, with
 * a new temporary password. A reset also signs the user out everywhere.
 */
export async function issueTemporaryPassword(
  db: Db,
  email: string,
): Promise<Credentials> {
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const existing = await findUserByEmail(db, email);

  if (existing) {
    const username = existing.username ?? (await freeUsername(db, email));
    await db
      .update(users)
      .set({
        username,
        passwordHash,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: temporaryPasswordExpiry(),
      })
      .where(eq(users.id, existing.id));
    await db.delete(authSessions).where(eq(authSessions.userId, existing.id));
    return { username, temporaryPassword: password };
  }

  const username = await freeUsername(db, email);
  await db.insert(users).values({
    email,
    username,
    passwordHash,
    mustChangePassword: true,
    temporaryPasswordExpiresAt: temporaryPasswordExpiry(),
  });
  return { username, temporaryPassword: password };
}

/**
 * Checks a username and password. Null for an unknown username or a wrong
 * password, with the same answer and about the same time for both.
 */
export async function verifyCredentials(
  db: Db,
  username: string,
  password: string,
): Promise<User | null> {
  const [row] = await db
    .select({ ...userColumns, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.username, username));
  const ok = await verifyPassword(
    password,
    row?.passwordHash ?? (await decoyHash()),
  );
  if (!row?.passwordHash || !ok) {
    return null;
  }
  if (needsRehash(row.passwordHash)) {
    // Made with older, weaker settings: store a new hash while the password
    // is at hand.
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, row.id));
  }
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    mustChangePassword: row.mustChangePassword,
    dailyBudgetMicroUsd: row.dailyBudgetMicroUsd,
    uploadCapped: row.uploadCapped,
    uploadMaxBytes: row.uploadMaxBytes,
    uploadMaxChars: row.uploadMaxChars,
    questionMaxChars: row.questionMaxChars,
    subjectMaxChars: row.subjectMaxChars,
    followupMaxChars: row.followupMaxChars,
  };
}

export type ChangePasswordResult =
  'ok' | 'wrong_current' | 'same_as_current' | 'temporary_expired';

/**
 * Sets a new password after checking the current one. Every other session
 * of the user ends: whoever else knew the old password is signed out.
 */
export async function changePassword(
  db: Db,
  user: User,
  currentPassword: string,
  newPassword: string,
  keepSessionToken: string,
): Promise<ChangePasswordResult> {
  if (
    !user.username ||
    !(await verifyCredentials(db, user.username, currentPassword))
  ) {
    return 'wrong_current';
  }
  if (
    user.mustChangePassword &&
    (await isTemporaryPasswordExpired(db, user.id))
  ) {
    return 'temporary_expired';
  }
  if (newPassword === currentPassword) {
    return 'same_as_current';
  }
  await db
    .update(users)
    .set({
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      temporaryPasswordExpiresAt: null,
    })
    .where(eq(users.id, user.id));
  await db
    .delete(authSessions)
    .where(
      and(
        eq(authSessions.userId, user.id),
        ne(authSessions.tokenHash, hashToken(keepSessionToken)),
      ),
    );
  return 'ok';
}
