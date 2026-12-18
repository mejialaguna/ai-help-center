/** @jest-environment node */
import { findUserBySession, verifyCredentials } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { jsonRequest, makeUser, TEST_PASSWORD } from '@/test/server';

import { POST } from './route';

function reset(id: string, cookie?: string): Promise<Response> {
  return POST(
    jsonRequest(
      `http://localhost/api/admin/users/${id}/reset`,
      {},
      cookie ? { cookie } : {},
    ),
    { params: Promise.resolve({ id }) },
  );
}

describe('POST /api/admin/users/[id]/reset', () => {
  it('gives the user a new temporary password and signs them out', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'boss@example.com', 'admin');
    const { user, token } = await makeUser(db, 'forgot@example.com');

    const response = await reset(user.id, cookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      credentials: { username: string; temporaryPassword: string };
    };
    expect(body.credentials.username).toBe('forgot');
    expect(await verifyCredentials(db, 'forgot', TEST_PASSWORD)).toBeNull();
    expect(
      await verifyCredentials(db, 'forgot', body.credentials.temporaryPassword),
    ).toMatchObject({ mustChangePassword: true });
    expect(await findUserBySession(db, token)).toBeNull();
  });

  it("does not reset another admin's password", async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'admin-a@example.com', 'admin');
    const { user, token } = await makeUser(db, 'admin-b@example.com', 'admin');

    const response = await reset(user.id, cookie);
    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty('credentials');
    expect(
      await verifyCredentials(db, 'admin-b', TEST_PASSWORD),
    ).not.toBeNull();
    expect(await findUserBySession(db, token)).not.toBeNull();
  });

  it('refuses anyone who is not an admin', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'plain@example.com');
    expect((await reset(user.id, cookie)).status).toBe(403);
    expect((await reset(user.id)).status).toBe(403);
  });

  it('answers 404 for an unknown user and 400 for a bad id', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'chief@example.com', 'admin');
    expect(
      (await reset('00000000-0000-4000-8000-000000000000', cookie)).status,
    ).toBe(404);
    expect((await reset('not-a-uuid', cookie)).status).toBe(400);
  });
});
