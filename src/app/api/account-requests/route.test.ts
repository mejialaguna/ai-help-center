/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { accountRequests, events, users } from '@/lib/db/schema';
import { jsonRequest } from '@/test/server';

import { POST } from './route';

const URL = 'http://localhost/api/account-requests';

async function rowsFor(email: string): Promise<number> {
  const db = await getDb();
  return (
    await db
      .select()
      .from(accountRequests)
      .where(eq(accountRequests.email, email))
  ).length;
}

async function lastEvent(): Promise<{ status: string } | undefined> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(events)
    .where(eq(events.type, 'account.request'));
  return rows.at(-1);
}

describe('POST /api/account-requests', () => {
  it('stores a request and logs it', async () => {
    const response = await POST(
      jsonRequest(URL, { email: ' Ana@Example.com ' }),
    );
    expect(response.status).toBe(202);
    expect(await rowsFor('ana@example.com')).toBe(1);
    expect(await lastEvent()).toMatchObject({ status: 'ok' });
  });

  it('refuses a request from another site', async () => {
    const response = await POST(
      jsonRequest(
        URL,
        { email: 'x@example.com' },
        { origin: 'https://evil.example' },
      ),
    );
    expect(response.status).toBe(403);
    expect(await rowsFor('x@example.com')).toBe(0);
  });

  it.each([
    'not-an-email',
    'a@example.com\r\nBcc: all@example.com',
    "x'; DROP TABLE users; --@example.com",
  ])('refuses the email %j', async (email) => {
    const response = await POST(jsonRequest(URL, { email }));
    expect(response.status).toBe(400);
    expect(await lastEvent()).toMatchObject({ status: 'invalid' });
  });

  it('answers a bot that fills the honeypot as if it worked, and stores nothing', async () => {
    const response = await POST(
      jsonRequest(URL, {
        email: 'bot@example.com',
        website: 'http://spam.example',
      }),
    );
    expect(response.status).toBe(202);
    expect(await rowsFor('bot@example.com')).toBe(0);
    expect(await lastEvent()).toMatchObject({ status: 'blocked_bot' });
  });

  it('keeps one request per email per day, with the same answer', async () => {
    const first = await POST(jsonRequest(URL, { email: 'twice@example.com' }));
    const second = await POST(jsonRequest(URL, { email: 'twice@example.com' }));
    expect(second.status).toBe(first.status);
    expect(await second.json()).toEqual(await first.json());
    expect(await rowsFor('twice@example.com')).toBe(1);
  });

  it('does not reveal that an email already has an account', async () => {
    const db = await getDb();
    await db.insert(users).values({ email: 'member@example.com' });
    const response = await POST(
      jsonRequest(URL, { email: 'member@example.com' }),
    );
    expect(response.status).toBe(202);
    expect(await rowsFor('member@example.com')).toBe(0);
  });

  it('allows 3 requests per network per day', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await POST(
        jsonRequest(
          URL,
          { email: `net${i}@example.com` },
          { 'x-forwarded-for': '198.51.100.7' },
        ),
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([202, 202, 202, 429]);
  });
});
