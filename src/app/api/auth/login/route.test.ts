/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/security/password';
import { createSession, getSession } from '@/lib/sources/sessions';
import { jsonRequest, makeUser, TEST_PASSWORD } from '@/test/server';

import { POST } from './route';

const URL = 'http://localhost/api/auth/login';

describe('POST /api/auth/login', () => {
  it('signs in and sets a safe session cookie', async () => {
    const db = await getDb();
    await makeUser(db, 'okay@example.com');
    const response = await POST(
      jsonRequest(URL, { username: 'OKAY', password: TEST_PASSWORD }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      mustChangePassword: false,
      role: 'user',
    });
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^ahc_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('says a temporary password must be changed', async () => {
    const db = await getDb();
    await makeUser(db, 'fresh@example.com', 'user', {
      mustChangePassword: true,
    });
    const response = await POST(
      jsonRequest(URL, { username: 'fresh', password: TEST_PASSWORD }),
    );
    expect(await response.json()).toMatchObject({ mustChangePassword: true });
  });

  it('gives one answer for a wrong password, an unknown user, and bad input', async () => {
    const db = await getDb();
    await makeUser(db, 'same@example.com');
    const answers = await Promise.all(
      [
        { username: 'same', password: 'wrong password' },
        { username: 'nobody', password: TEST_PASSWORD },
        { username: "x' OR '1'='1", password: 'x' },
      ].map(async (body) => {
        const response = await POST(jsonRequest(URL, body));
        return [response.status, await response.json()];
      }),
    );
    expect(answers).toEqual([
      [401, { error: 'Wrong username or password.' }],
      [401, { error: 'Wrong username or password.' }],
      [401, { error: 'Wrong username or password.' }],
    ]);
  });

  it('locks a username on one network after 10 wrong passwords', async () => {
    const db = await getDb();
    await makeUser(db, 'target@example.com');
    const attacker = { 'x-forwarded-for': '198.51.100.7' };
    for (let i = 0; i < 10; i += 1) {
      const response = await POST(
        jsonRequest(
          URL,
          { username: 'target', password: `guess ${i}` },
          attacker,
        ),
      );
      expect(response.status).toBe(401);
    }
    // Even the right password is refused from that network now.
    const locked = await POST(
      jsonRequest(
        URL,
        { username: 'target', password: TEST_PASSWORD },
        attacker,
      ),
    );
    expect(locked.status).toBe(429);
    // The real user on another network can still sign in.
    const owner = await POST(
      jsonRequest(URL, { username: 'target', password: TEST_PASSWORD }),
    );
    expect(owner.status).toBe(200);
  });

  it('locks a username everywhere after 50 wrong passwords', async () => {
    const db = await getDb();
    await makeUser(db, 'spread@example.com');
    // Each guess comes from a new network.
    const statuses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        POST(
          jsonRequest(URL, { username: 'spread', password: `guess ${i}` }),
        ).then((response) => response.status),
      ),
    );
    expect(statuses.every((status) => status === 401)).toBe(true);
    const locked = await POST(
      jsonRequest(URL, { username: 'spread', password: TEST_PASSWORD }),
    );
    expect(locked.status).toBe(429);
  }, 30_000);

  it('checks no more than 10 guesses when they arrive at the same moment', async () => {
    const db = await getDb();
    await makeUser(db, 'burst@example.com');
    const statuses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        POST(
          jsonRequest(
            URL,
            { username: 'burst', password: `guess ${i}` },
            { 'x-forwarded-for': '198.51.100.8' },
          ),
        ).then((response) => response.status),
      ),
    );
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(15);
  });

  it('does not count a right password toward the limit', async () => {
    const db = await getDb();
    await makeUser(db, 'often@example.com');
    for (let i = 0; i < 12; i += 1) {
      const response = await POST(
        jsonRequest(
          URL,
          { username: 'often', password: TEST_PASSWORD },
          { 'x-forwarded-for': '198.51.100.9' },
        ),
      );
      expect(response.status).toBe(200);
    }
  });

  it('refuses an expired temporary password, after the right password only', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'late@example.com', 'user', {
      mustChangePassword: true,
    });
    await db
      .update(users)
      .set({ temporaryPasswordExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id));

    const expired = await POST(
      jsonRequest(URL, { username: 'late', password: TEST_PASSWORD }),
    );
    expect(expired.status).toBe(403);
    expect(expired.headers.get('set-cookie')).toBeNull();
    expect(await expired.json()).toEqual({
      error:
        'This temporary password has expired. Ask the admin for a new one.',
    });
    // A wrong password gets the usual answer, so strangers learn nothing.
    const wrong = await POST(
      jsonRequest(URL, { username: 'late', password: 'wrong password' }),
    );
    expect(wrong.status).toBe(401);
  });

  it('upgrades a hash made with older settings at sign-in', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'oldhash@example.com');
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(TEST_PASSWORD, 16384) })
      .where(eq(users.id, user.id));

    const response = await POST(
      jsonRequest(URL, { username: 'oldhash', password: TEST_PASSWORD }),
    );
    expect(response.status).toBe(200);
    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id));
    expect(row?.passwordHash).toMatch(/^scrypt\$131072\$8\$1\$/);
  });

  it('moves this browser’s sessions to the user who signs in', async () => {
    const db = await getDb();
    const { user } = await makeUser(db, 'mover@example.com');
    const visitorId = '6a2f1c3e-9b7d-4e5f-8a1b-2c3d4e5f6a7b';
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId },
      {
        title: 'Notes',
        paragraphs: ['A note.'],
        totalChars: 7,
        truncated: false,
      },
      { kind: 'text' },
    );
    const response = await POST(
      jsonRequest(
        URL,
        { username: 'mover', password: TEST_PASSWORD },
        { cookie: `ahc_visitor=${visitorId}` },
      ),
    );
    expect(response.status).toBe(200);
    expect(
      await getSession(db, session.article.slug, {
        kind: 'user',
        userId: user.id,
      }),
    ).toBeDefined();
  });

  it('refuses a request from another site', async () => {
    const response = await POST(
      jsonRequest(
        URL,
        { username: 'a', password: 'b' },
        { origin: 'https://evil.example' },
      ),
    );
    expect(response.status).toBe(403);
  });
});
