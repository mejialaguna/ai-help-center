/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { getDb } from '@/lib/db/client';
import { findUserBySession, verifyCredentials } from '@/lib/auth';
import { accountRequests, users } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { jsonRequest, makeUser, TEST_PASSWORD } from '@/test/server';

import { POST } from './route';

// Email is not set up in tests. The mock records what would be sent.
jest.mock('@/lib/email', () => ({
  sendEmail: jest.fn(() =>
    Promise.resolve({ sent: false, reason: 'not_configured' }),
  ),
}));
const sendEmailMock = jest.mocked(sendEmail);

async function newRequest(
  email: string,
  kind: 'seat' | 'reset' = 'seat',
): Promise<string> {
  const db = await getDb();
  const [row] = await db
    .insert(accountRequests)
    .values({ email, kind, ipHash: 'h' })
    .returning();
  if (!row) {
    throw new Error('no row');
  }
  return row.id;
}

function decide(
  id: string,
  action: string,
  cookie?: string,
  origin?: string,
): Promise<Response> {
  const url = `http://localhost/api/admin/requests/${id}`;
  return POST(
    jsonRequest(
      url,
      { action },
      { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    ),
    { params: Promise.resolve({ id }) },
  );
}

describe('POST /api/admin/requests/[id]', () => {
  it('refuses anyone who is not an admin', async () => {
    const db = await getDb();
    const id = await newRequest('a@example.com');
    expect((await decide(id, 'approve')).status).toBe(403);
    const { cookie } = await makeUser(db, 'plain@example.com');
    expect((await decide(id, 'approve', cookie)).status).toBe(403);
  });

  it('refuses an admin request from another site', async () => {
    const db = await getDb();
    const id = await newRequest('b@example.com');
    const { cookie } = await makeUser(db, 'admin1@example.com', 'admin');
    expect(
      (await decide(id, 'approve', cookie, 'https://evil.example')).status,
    ).toBe(403);
  });

  it('approves: creates the user with a temporary password, once', async () => {
    const db = await getDb();
    const id = await newRequest('c@example.com');
    const { cookie } = await makeUser(db, 'admin2@example.com', 'admin');

    const response = await decide(id, 'approve', cookie);
    expect(response.status).toBe(200);
    // Email is not set up in tests, so the admin sends the credentials.
    const body = (await response.json()) as {
      emailed: boolean;
      credentials: { username: string; temporaryPassword: string };
    };
    expect(body.emailed).toBe(false);
    expect(body.credentials.username).toBe('cuser');
    expect(
      await verifyCredentials(
        db,
        body.credentials.username,
        body.credentials.temporaryPassword,
      ),
    ).toMatchObject({ email: 'c@example.com', mustChangePassword: true });

    expect((await decide(id, 'deny', cookie)).status).toBe(409);
  });

  it('approves a reset: a new temporary password for the same account', async () => {
    const db = await getDb();
    const { user, token } = await makeUser(db, 'resetme@example.com');
    const id = await newRequest('resetme@example.com', 'reset');
    const { cookie } = await makeUser(db, 'admin-reset@example.com', 'admin');

    const response = await decide(id, 'approve', cookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      credentials: { username: string; temporaryPassword: string };
    };
    expect(body.credentials.username).toBe(user.username);
    expect(
      await verifyCredentials(
        db,
        body.credentials.username,
        body.credentials.temporaryPassword,
      ),
    ).toMatchObject({ id: user.id, mustChangePassword: true });
    // The old sign-ins end.
    expect(await findUserBySession(db, token)).toBeNull();
    // Still one account for the email.
    expect(
      await db
        .select()
        .from(users)
        .where(eq(users.email, 'resetme@example.com')),
    ).toHaveLength(1);
  });

  it('refuses a seat request for an email that has an account now', async () => {
    const db = await getDb();
    const { token } = await makeUser(db, 'twice@example.com');
    const id = await newRequest('twice@example.com');
    const { cookie } = await makeUser(db, 'admin8@example.com', 'admin');

    const response = await decide(id, 'approve', cookie);
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty('credentials');
    // The live account keeps its password and its sign-ins.
    expect(await verifyCredentials(db, 'twice', TEST_PASSWORD)).not.toBeNull();
    expect(await findUserBySession(db, token)).not.toBeNull();
    // The request stays pending, so the admin can deny it.
    expect((await decide(id, 'deny', cookie)).status).toBe(200);
  });

  it('refuses a reset request for an email with no account', async () => {
    const db = await getDb();
    const id = await newRequest('gone@example.com', 'reset');
    const { cookie } = await makeUser(db, 'admin9@example.com', 'admin');

    expect((await decide(id, 'approve', cookie)).status).toBe(409);
    expect(
      await db.select().from(users).where(eq(users.email, 'gone@example.com')),
    ).toHaveLength(0);
  });

  it('refuses a reset request for an admin account', async () => {
    const db = await getDb();
    await makeUser(db, 'admin-target@example.com', 'admin');
    const id = await newRequest('admin-target@example.com', 'reset');
    const { cookie } = await makeUser(db, 'admin10@example.com', 'admin');

    const response = await decide(id, 'approve', cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty('credentials');
    expect(
      await verifyCredentials(db, 'admin-target', TEST_PASSWORD),
    ).not.toBeNull();
  });

  it('does not let an admin on a temporary password decide', async () => {
    const db = await getDb();
    const id = await newRequest('f@example.com');
    const { cookie } = await makeUser(db, 'admin5@example.com', 'admin', {
      mustChangePassword: true,
    });
    expect((await decide(id, 'approve', cookie)).status).toBe(403);
  });

  it('denies without creating a user', async () => {
    const db = await getDb();
    const id = await newRequest('d@example.com');
    const { cookie } = await makeUser(db, 'admin3@example.com', 'admin');
    expect((await decide(id, 'deny', cookie)).status).toBe(200);
    const found = await db
      .select()
      .from(users)
      .where(eq(users.email, 'd@example.com'));
    expect(found).toHaveLength(0);
  });

  it('emails the person that a seat request was denied', async () => {
    const db = await getDb();
    const id = await newRequest('denied@example.com');
    const { cookie } = await makeUser(db, 'admin6@example.com', 'admin');
    sendEmailMock.mockClear();
    sendEmailMock.mockResolvedValueOnce({ sent: true });

    const response = await decide(id, 'deny', cookie);
    expect(await response.json()).toMatchObject({
      status: 'denied',
      emailed: true,
    });
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const message = sendEmailMock.mock.calls[0]?.[0];
    expect(message?.to).toBe('denied@example.com');
    expect(message?.text).toContain('request for a seat was not approved');
  });

  it('says a denial was not emailed when email is not set up', async () => {
    const db = await getDb();
    const id = await newRequest('reset-denied@example.com', 'reset');
    const { cookie } = await makeUser(db, 'admin7@example.com', 'admin');
    sendEmailMock.mockClear();

    const response = await decide(id, 'deny', cookie);
    expect(await response.json()).toMatchObject({
      status: 'denied',
      emailed: false,
    });
    expect(sendEmailMock.mock.calls[0]?.[0].text).toContain(
      'request for a new password was not approved',
    );
  });

  it('refuses a bad id or action', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'admin4@example.com', 'admin');
    expect((await decide("1' OR '1'='1", 'approve', cookie)).status).toBe(400);
    const id = await newRequest('e@example.com');
    expect((await decide(id, 'delete-everything', cookie)).status).toBe(400);
  });
});
