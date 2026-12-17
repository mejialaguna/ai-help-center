/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { accountRequests } from '@/lib/db/schema';
import { jsonRequest, makeUser } from '@/test/server';

import { POST } from './route';

const URL = 'http://localhost/api/account/reset-request';

async function requestsFor(
  email: string,
): Promise<{ kind: 'seat' | 'reset' }[]> {
  const db = await getDb();
  return db
    .select({ kind: accountRequests.kind })
    .from(accountRequests)
    .where(eq(accountRequests.email, email));
}

describe('POST /api/account/reset-request', () => {
  it('needs a signed-in user', async () => {
    const response = await POST(jsonRequest(URL, {}));
    expect(response.status).toBe(401);
  });

  it('refuses a request from another site', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'evilreset@example.com');
    const response = await POST(
      jsonRequest(URL, {}, { cookie, origin: 'https://evil.example' }),
    );
    expect(response.status).toBe(403);
    expect(await requestsFor('evilreset@example.com')).toEqual([]);
  });

  it("stores one reset request for the user's own email per day", async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'selfreset@example.com');
    const first = await POST(jsonRequest(URL, {}, { cookie }));
    const second = await POST(jsonRequest(URL, {}, { cookie }));
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(await requestsFor('selfreset@example.com')).toEqual([
      { kind: 'reset' },
    ]);
  });
});
