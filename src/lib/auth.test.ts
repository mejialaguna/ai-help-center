/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { authSessions, users } from '@/lib/db/schema';
import { hashToken } from '@/lib/security/tokens';
import { makeUser, TEST_PASSWORD } from '@/test/server';

import {
  changePassword,
  createAuthSession,
  findUserBySession,
  isTemporaryPasswordExpired,
  issueTemporaryPassword,
  verifyCredentials,
} from './auth';

describe('temporary passwords', () => {
  it('creates an account with a username from the email', async () => {
    const db = await getDb();
    const { username, temporaryPassword } = await issueTemporaryPassword(
      db,
      'Ana.Lopez@example.com',
    );
    expect(username).toBe('ana.lopez');
    const user = await verifyCredentials(db, username, temporaryPassword);
    expect(user).toMatchObject({
      email: 'Ana.Lopez@example.com',
      mustChangePassword: true,
      role: 'user',
    });

    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.username, username));
    expect(row?.passwordHash).not.toContain(temporaryPassword);
  });

  it('sets a temporary password to expire in 7 days, and clears it on change', async () => {
    const db = await getDb();
    const before = Date.now();
    const { username, temporaryPassword } = await issueTemporaryPassword(
      db,
      'expiry@example.com',
    );
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.username, username));
    const expiresAt = row?.temporaryPasswordExpiresAt?.getTime() ?? 0;
    const week = 7 * 24 * 60 * 60 * 1000;
    expect(expiresAt).toBeGreaterThanOrEqual(before + week);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + week);
    if (!row) {
      throw new Error('no row');
    }
    expect(await isTemporaryPasswordExpired(db, row.id)).toBe(false);

    const user = await verifyCredentials(db, username, temporaryPassword);
    if (!user) {
      throw new Error('no user');
    }
    const token = await createAuthSession(db, user.id);
    expect(
      await changePassword(
        db,
        user,
        temporaryPassword,
        'my own long password',
        token,
      ),
    ).toBe('ok');
    const [after] = await db.select().from(users).where(eq(users.id, user.id));
    expect(after?.temporaryPasswordExpiresAt).toBeNull();
  });

  it('gives a second person with the same name a different username', async () => {
    const db = await getDb();
    const first = await issueTemporaryPassword(db, 'sam@one.example');
    const second = await issueTemporaryPassword(db, 'sam@two.example');
    expect(first.username).toBe('sam');
    expect(second.username).not.toBe('sam');
    expect(second.username).toMatch(/^sam/);
  });

  it('a reset replaces the old password and signs the user out', async () => {
    const db = await getDb();
    const { user, token } = await makeUser(db, 'reset@example.com');
    const { username, temporaryPassword } = await issueTemporaryPassword(
      db,
      'reset@example.com',
    );
    expect(username).toBe(user.username);
    expect(await verifyCredentials(db, username, TEST_PASSWORD)).toBeNull();
    expect(
      await verifyCredentials(db, username, temporaryPassword),
    ).not.toBeNull();
    expect(await findUserBySession(db, token)).toBeNull();
  });
});

describe('verifyCredentials', () => {
  it('gives the same null for a wrong password and an unknown username', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'check@example.com');
    expect(
      await verifyCredentials(db, user.username ?? '', 'wrong password!'),
    ).toBeNull();
    expect(
      await verifyCredentials(db, 'nobody-here', TEST_PASSWORD),
    ).toBeNull();
    expect(
      await verifyCredentials(db, user.username ?? '', TEST_PASSWORD),
    ).toMatchObject({
      id: user.id,
    });
  });
});

describe('changePassword', () => {
  it('needs the current password and a different new one', async () => {
    const db = await getDb();
    const { user, token } = await makeUser(db, 'change@example.com');
    expect(
      await changePassword(db, user, 'not it', 'a brand new password', token),
    ).toBe('wrong_current');
    expect(
      await changePassword(db, user, TEST_PASSWORD, TEST_PASSWORD, token),
    ).toBe('same_as_current');
  });

  it('clears the temporary flag and ends every other session', async () => {
    const db = await getDb();
    const { user, token } = await makeUser(db, 'temp@example.com', 'user', {
      mustChangePassword: true,
    });
    const other = await createAuthSession(db, user.id);

    expect(
      await changePassword(
        db,
        user,
        TEST_PASSWORD,
        'my own long password',
        token,
      ),
    ).toBe('ok');
    expect(await findUserBySession(db, token)).toMatchObject({
      mustChangePassword: false,
    });
    expect(await findUserBySession(db, other)).toBeNull();
    expect(
      await verifyCredentials(db, user.username ?? '', 'my own long password'),
    ).not.toBeNull();
  });
});

describe('sessions', () => {
  it('stores only a hash of the cookie value', async () => {
    const db = await getDb();
    const { token } = await makeUser(db, 'session@example.com');
    const rows = await db.select().from(authSessions);
    expect(rows.some((row) => row.tokenHash === token)).toBe(false);
    expect(rows.some((row) => row.tokenHash === hashToken(token))).toBe(true);
  });
});
