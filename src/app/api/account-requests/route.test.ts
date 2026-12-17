/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { accountRequests, events, users } from '@/lib/db/schema';
import { jsonRequest } from '@/test/server';

import { POST } from './route';

const URL = 'http://localhost/api/account-requests';

async function rowsFor(email: string): Promise<number> {
  return (await requestsFor(email)).length;
}

async function requestsFor(
  email: string,
): Promise<{ kind: 'seat' | 'reset' }[]> {
  const db = await getDb();
  return db
    .select({ kind: accountRequests.kind })
    .from(accountRequests)
    .where(eq(accountRequests.email, email));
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

  it('stores a new seat request with the kind seat', async () => {
    await POST(jsonRequest(URL, { email: 'seat@example.com' }));
    expect(await requestsFor('seat@example.com')).toEqual([{ kind: 'seat' }]);
  });

  it('says an email already has an account and stores no seat request', async () => {
    const db = await getDb();
    await db.insert(users).values({ email: 'member@example.com' });
    const response = await POST(
      jsonRequest(URL, { email: 'member@example.com' }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'account_exists' });
    expect(await rowsFor('member@example.com')).toBe(0);
    expect(await lastEvent()).toMatchObject({ status: 'account_exists' });
  });

  it('stores a password reset request for an existing account', async () => {
    const db = await getDb();
    await db.insert(users).values({ email: 'forgot@example.com' });
    const response = await POST(
      jsonRequest(URL, { email: 'forgot@example.com', kind: 'reset' }),
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      message:
        'Request sent. If the admin approves it, you get a new temporary password.',
    });
    expect(await requestsFor('forgot@example.com')).toEqual([
      { kind: 'reset' },
    ]);
  });

  it('says no account has the email for a reset, and stores nothing', async () => {
    const response = await POST(
      jsonRequest(URL, { email: 'nobody@example.com', kind: 'reset' }),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'no_account' });
    expect(await rowsFor('nobody@example.com')).toBe(0);
  });

  it('refuses an unknown request kind', async () => {
    const response = await POST(
      jsonRequest(URL, { email: 'kind@example.com', kind: 'admin' }),
    );
    expect(response.status).toBe(400);
  });

  it('counts account checks in the network limit', async () => {
    const db = await getDb();
    await db.insert(users).values({ email: 'probe@example.com' });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const response = await POST(
        jsonRequest(
          URL,
          { email: 'probe@example.com' },
          { 'x-forwarded-for': '198.51.100.8' },
        ),
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([409, 409, 409, 429]);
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
