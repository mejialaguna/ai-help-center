/** @jest-environment node */
import { getDb } from '@/lib/db/client';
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

  it('locks a username for the day after 10 wrong passwords', async () => {
    const db = await getDb();
    await makeUser(db, 'target@example.com');
    for (let i = 0; i < 10; i += 1) {
      const response = await POST(
        jsonRequest(URL, { username: 'target', password: `guess ${i}` }),
      );
      expect(response.status).toBe(401);
    }
    // Even the right password is refused now, from a new network too.
    const locked = await POST(
      jsonRequest(URL, { username: 'target', password: TEST_PASSWORD }),
    );
    expect(locked.status).toBe(429);
  });

  it('checks no more than 10 guesses when they arrive at the same moment', async () => {
    const db = await getDb();
    await makeUser(db, 'burst@example.com');
    const statuses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        POST(
          jsonRequest(URL, { username: 'burst', password: `guess ${i}` }),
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
        jsonRequest(URL, { username: 'often', password: TEST_PASSWORD }),
      );
      expect(response.status).toBe(200);
    }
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
