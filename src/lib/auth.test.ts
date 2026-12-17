/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { authSessions, loginTokens, users } from '@/lib/db/schema';
import { hashToken } from '@/lib/security/tokens';

import {
  createAuthSession,
  createLoginToken,
  findUserBySession,
  loginLinkFor,
  redeemLoginToken,
} from './auth';

describe('sign-in links', () => {
  it('works once', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'new@example.com', 'invite');
    const user = await redeemLoginToken(db, token);
    expect(user).toMatchObject({ email: 'new@example.com', role: 'user' });
    expect(await redeemLoginToken(db, token)).toBeNull();
  });

  it('works once even when two requests race', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'race@example.com', 'invite');
    const results = await Promise.all([
      redeemLoginToken(db, token),
      redeemLoginToken(db, token),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
  });

  it('stops working after it expires', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'late@example.com', 'invite');
    await db
      .update(loginTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(loginTokens.tokenHash, hashToken(token)));
    expect(await redeemLoginToken(db, token)).toBeNull();
  });

  it('stores only a hash of the token', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'hash@example.com', 'login');
    const rows = await db.select().from(loginTokens);
    expect(rows.some((row) => row.tokenHash === token)).toBe(false);
    expect(rows.some((row) => row.tokenHash === hashToken(token))).toBe(true);
  });

  it('gives a login link only to an existing user', async () => {
    const db = await getDb();
    expect(await loginLinkFor(db, 'stranger@example.com')).toBeNull();
    await db.insert(users).values({ email: 'member@example.com' });
    expect(await loginLinkFor(db, 'member@example.com')).toMatch(
      /^http:\/\/localhost:3000\/auth\/verify\?token=[A-Za-z0-9_-]{43}$/,
    );
  });

  it('does not create a user from a login link for a stranger', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'nobody@example.com', 'login');
    expect(await redeemLoginToken(db, token)).toBeNull();
    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'nobody@example.com'));
    expect(row).toBeUndefined();
  });
});

describe('sessions', () => {
  it('finds the user by cookie and stores only a hash', async () => {
    const db = await getDb();
    const [user] = await db
      .insert(users)
      .values({ email: 's@example.com' })
      .returning();
    if (!user) {
      throw new Error('no user');
    }
    const token = await createAuthSession(db, user.id);
    expect(await findUserBySession(db, token)).toMatchObject({
      email: 's@example.com',
    });
    expect(await findUserBySession(db, `${token.slice(0, -1)}x`)).toBeNull();
    const rows = await db.select().from(authSessions);
    expect(rows.some((row) => row.tokenHash === token)).toBe(false);
  });

  describe('admin role', () => {
    it('follows ADMIN_EMAILS at sign-in, so a removed admin loses the role', async () => {
      const db = await getDb();
      // ADMIN_EMAILS is empty in tests (jest.env.ts).
      await db
        .insert(users)
        .values({ email: 'former@example.com', role: 'admin' });
      const token = await createLoginToken(db, 'former@example.com', 'login');
      expect(await redeemLoginToken(db, token)).toMatchObject({ role: 'user' });
      const [row] = await db
        .select()
        .from(users)
        .where(eq(users.email, 'former@example.com'));
      expect(row?.role).toBe('user');
    });
  });
});
