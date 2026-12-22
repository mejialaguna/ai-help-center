/** @jest-environment node */
import { getDb } from '@/lib/db/client';
import { jsonRequest, makeUser } from '@/test/server';
import { listActiveCards } from '@/lib/teachers/store';
import type * as StoreModule from '@/lib/teachers/store';
import { suggestTeacherFor } from '@/lib/teachers/suggest';
import type * as SuggestModule from '@/lib/teachers/suggest';

import { POST } from './route';

// The real store; a test can make one read fail.
jest.mock('@/lib/teachers/store', () => {
  const actual = jest.requireActual<typeof StoreModule>('@/lib/teachers/store');
  return { ...actual, listActiveCards: jest.fn(actual.listActiveCards) };
});
const listMock = jest.mocked(listActiveCards);

// The real suggestion; a test can say the keyword rules chose.
jest.mock('@/lib/teachers/suggest', () => {
  const actual = jest.requireActual<typeof SuggestModule>(
    '@/lib/teachers/suggest',
  );
  return { ...actual, suggestTeacherFor: jest.fn(actual.suggestTeacherFor) };
});
const suggestMock = jest.mocked(suggestTeacherFor);

// The demo router answers (AI_PROVIDER=mock): no paid call.
const URL = 'http://localhost:3000/api/teacher-suggestion';

describe('POST /api/teacher-suggestion', () => {
  it('answers a signed-in learner with the teacher that fits, or general', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'suggest@example.com');
    const fits = await POST(
      jsonRequest(URL, { subject: 'How do I add fractions?' }, { cookie }),
    );
    expect(fits.status).toBe(200);
    // The demo router chose: demo mode has no AI, so no AI badge.
    expect(await fits.json()).toEqual({ teacher: 'math', ai: false });

    const none = await POST(
      jsonRequest(URL, { subject: 'Tell me a story' }, { cookie }),
    );
    expect(await none.json()).toEqual({ teacher: 'general', ai: false });
  });

  it('says ai: true only when Jev chose', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'suggest-keywords@example.com');
    const ask = (): Promise<Response> =>
      POST(
        jsonRequest(URL, { subject: 'How do I add fractions?' }, { cookie }),
      );
    suggestMock.mockResolvedValueOnce({ teacher: 'math', by: 'jev' });
    expect(await (await ask()).json()).toEqual({ teacher: 'math', ai: true });
    suggestMock.mockResolvedValueOnce({ teacher: 'math', by: 'keywords' });
    expect(await (await ask()).json()).toEqual({ teacher: 'math', ai: false });
  });

  it('refuses a visitor, and an account on a temporary password', async () => {
    const db = await getDb();
    expect(
      (await POST(jsonRequest(URL, { subject: 'Fractions' }))).status,
    ).toBe(401);
    const { cookie } = await makeUser(db, 'temp-suggest@example.com', 'user', {
      mustChangePassword: true,
    });
    expect(
      (await POST(jsonRequest(URL, { subject: 'Fractions' }, { cookie })))
        .status,
    ).toBe(401);
  });

  it('takes a subject of 1,000 characters', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'long-suggest@example.com');
    const subject = 'How do I add fractions? '.padEnd(1000, 'x');
    const response = await POST(jsonRequest(URL, { subject }, { cookie }));
    expect(response.status).toBe(200);
  });

  it('refuses a bad body, another site, and text that is not JSON', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'bad-suggest@example.com');
    for (const body of [
      {},
      { subject: 'x' },
      { subject: 'x'.repeat(500_001) },
      { subject: 'Fractions', extra: true },
    ]) {
      expect((await POST(jsonRequest(URL, body, { cookie }))).status).toBe(400);
    }
    expect(
      (
        await POST(
          jsonRequest(
            URL,
            { subject: 'Fractions' },
            { cookie, origin: 'https://evil.example' },
          ),
        )
      ).status,
    ).toBe(403);
    const plain = new Request(URL, {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', cookie },
      body: 'subject=Fractions',
    });
    expect((await POST(plain)).status).toBe(403);
  });

  it('answers 503 with a plain message when the server fails, so the page keeps the keywords', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'down-suggest@example.com');
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    listMock.mockRejectedValueOnce(new Error('database gone'));
    try {
      const response = await POST(
        jsonRequest(URL, { subject: 'Fractions' }, { cookie }),
      );
      expect(response.status).toBe(503);
      const body = JSON.stringify(await response.json());
      expect(body).not.toContain('database gone');
    } finally {
      error.mockRestore();
    }
  });

  it('answers 429 with Retry-After past 30 requests a minute from one address', async () => {
    const ip = { 'x-forwarded-for': '198.51.100.9' };
    for (let i = 0; i < 30; i += 1) {
      expect((await POST(jsonRequest(URL, {}, ip))).status).toBe(400);
    }
    const response = await POST(jsonRequest(URL, {}, ip));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});
