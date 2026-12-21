/** @jest-environment node */
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { teacherRequests } from '@/lib/db/schema';
import { jsonRequest, makeUser } from '@/test/server';

import { POST } from './route';

// The demo provider reviews (AI_PROVIDER=mock): no paid call.
jest.mock('@/lib/email', () => ({
  sendEmail: jest.fn(() =>
    Promise.resolve({ sent: false, reason: 'not_configured' }),
  ),
}));

const URL = 'http://localhost:3000/api/teacher-requests';

describe('POST /api/teacher-requests', () => {
  it('answers a signed-in learner with the text to show, and a teacher that fits', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'asker@example.com');
    const response = await POST(
      jsonRequest(
        URL,
        { type: 'Algebra', details: 'Solve for x.' },
        { cookie },
      ),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      status: 'redirected',
      teacher: { slug: 'math', name: 'Math' },
    });
  });

  it('refuses a visitor, and an account on a temporary password', async () => {
    const db = await getDb();
    expect((await POST(jsonRequest(URL, { type: 'Music' }))).status).toBe(401);
    const { cookie } = await makeUser(db, 'temp@example.com', 'user', {
      mustChangePassword: true,
    });
    expect(
      (await POST(jsonRequest(URL, { type: 'Music' }, { cookie }))).status,
    ).toBe(401);
  });

  it('refuses a bad body, another site, and text that is not JSON', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'bad@example.com');
    for (const body of [
      {},
      { type: 'x' },
      { type: 'x'.repeat(61) },
      { type: 'Music', details: 'x'.repeat(301) },
      { type: 'Music', extra: true },
    ]) {
      expect((await POST(jsonRequest(URL, body, { cookie }))).status).toBe(400);
    }
    expect(
      (
        await POST(
          jsonRequest(
            URL,
            { type: 'Music' },
            { cookie, origin: 'https://evil.example' },
          ),
        )
      ).status,
    ).toBe(403);
    const plain = new Request(URL, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', cookie },
      body: 'type=Music',
    });
    expect((await POST(plain)).status).toBe(403);
  });

  it('takes a new request once the last one is done', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'twice@example.com');
    const first = await POST(
      jsonRequest(URL, { type: 'Gardening' }, { cookie }),
    );
    expect(first.status).toBe(201);
    // The demo build finishes at once, so a new request is taken.
    const second = await POST(
      jsonRequest(URL, { type: 'Algebra' }, { cookie }),
    );
    expect(second.status).toBe(201);
  });

  it('answers 409 while the last request is still being built', async () => {
    const db = await getDb();
    const { cookie, user } = await makeUser(db, 'waiting@example.com');
    await db.insert(teacherRequests).values({
      userId: user.id,
      type: 'Art',
      details: '',
      status: 'building',
    });
    const response = await POST(
      jsonRequest(URL, { type: 'Algebra' }, { cookie }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'busy' });
  });

  it('answers 429 past the daily requests of one learner', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'many@example.com');
    for (let i = 0; i < env.TEACHER_REQUESTS_PER_USER_PER_DAY; i += 1) {
      expect(
        (await POST(jsonRequest(URL, { type: 'Algebra' }, { cookie }))).status,
      ).toBe(201);
    }
    const response = await POST(
      jsonRequest(URL, { type: 'Algebra' }, { cookie }),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'daily_limit' });
  });

  it("answers 429 only past an admin's higher daily cap", async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'boss-many@example.com', 'admin');
    for (let i = 0; i < env.TEACHER_REQUESTS_PER_ADMIN_PER_DAY; i += 1) {
      expect(
        (await POST(jsonRequest(URL, { type: 'Algebra' }, { cookie }))).status,
      ).toBe(201);
    }
    const response = await POST(
      jsonRequest(URL, { type: 'Algebra' }, { cookie }),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'daily_limit' });
  });

  it('answers 429 with Retry-After past 5 requests a minute from one address', async () => {
    const ip = { 'x-forwarded-for': '198.51.100.7' };
    for (let i = 0; i < 5; i += 1) {
      expect((await POST(jsonRequest(URL, {}, ip))).status).toBe(400);
    }
    const response = await POST(jsonRequest(URL, {}, ip));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});
