/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { findUserBySession, verifyCredentials } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { accountRequests, users } from '@/lib/db/schema';
import { jsonRequest, makeUser, TEST_PASSWORD } from '@/test/server';

import { POST as login } from '../../../auth/login/route';
import { DELETE, PATCH } from './route';

function url(id: string): string {
  return `http://localhost/api/admin/users/${id}`;
}

function setActive(
  id: string,
  active: boolean,
  cookie?: string,
  origin?: string,
): Promise<Response> {
  return PATCH(
    jsonRequest(
      url(id),
      { active },
      { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    ),
    { params: Promise.resolve({ id }) },
  );
}

function remove(id: string, cookie?: string): Promise<Response> {
  const request = jsonRequest(url(id), {}, cookie ? { cookie } : {});
  return DELETE(new Request(request, { method: 'DELETE', body: null }), {
    params: Promise.resolve({ id }),
  });
}

function signIn(username: string, password = TEST_PASSWORD): Promise<Response> {
  return login(
    jsonRequest('http://localhost/api/auth/login', { username, password }),
  );
}

describe('PATCH /api/admin/users/[id]', () => {
  it('deactivates a seat: signs the user out and refuses sign-in', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'seatboss@example.com', 'admin');
    const { user, token } = await makeUser(db, 'seatuser@example.com');

    const response = await setActive(user.id, false, cookie);
    expect(response.status).toBe(200);
    expect(await findUserBySession(db, token)).toBeNull();

    const refused = await signIn('seatuser');
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: 'This account is deactivated. Contact the admin.',
    });
    // A wrong password still gets the plain answer: no hint about the seat.
    expect((await signIn('seatuser', 'wrong password')).status).toBe(401);
  });

  it('activates a seat again: sign-in works', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'seatboss2@example.com', 'admin');
    const { user } = await makeUser(db, 'backagain@example.com');

    await setActive(user.id, false, cookie);
    expect((await setActive(user.id, true, cookie)).status).toBe(200);
    expect((await signIn('backagain')).status).toBe(200);
  });

  it('never deactivates an admin account', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'seatboss3@example.com', 'admin');
    const other = await makeUser(db, 'otheradmin@example.com', 'admin');

    const response = await setActive(other.user.id, false, cookie);
    expect(response.status).toBe(409);
    expect(await findUserBySession(db, other.token)).not.toBeNull();
    const [row] = await db
      .select({ deactivatedAt: users.deactivatedAt })
      .from(users)
      .where(eq(users.id, other.user.id));
    expect(row?.deactivatedAt).toBeNull();
  });

  it('refuses anyone who is not an admin, and other sites', async () => {
    const db = await getDb();
    const plain = await makeUser(db, 'notboss@example.com');
    const target = await makeUser(db, 'target1@example.com');
    const boss = await makeUser(db, 'seatboss4@example.com', 'admin');

    expect((await setActive(target.user.id, false)).status).toBe(403);
    expect((await setActive(target.user.id, false, plain.cookie)).status).toBe(
      403,
    );
    expect(
      (
        await setActive(
          target.user.id,
          false,
          boss.cookie,
          'https://evil.example',
        )
      ).status,
    ).toBe(403);
    expect(await findUserBySession(db, target.token)).not.toBeNull();
  });

  it('answers 404 for an unknown user and 400 for a bad body', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'seatboss5@example.com', 'admin');
    const unknown = '3f1e2d4c-5b6a-4789-9abc-def012345678';
    expect((await setActive(unknown, false, cookie)).status).toBe(404);

    const bad = await PATCH(
      jsonRequest(url(unknown), { active: 'no' }, { cookie }),
      { params: Promise.resolve({ id: unknown }) },
    );
    expect(bad.status).toBe(400);
  });
});

describe('DELETE /api/admin/users/[id]', () => {
  it('deletes the user, their sessions and their requests', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'delboss@example.com', 'admin');
    const { user, token } = await makeUser(db, 'gone@example.com');
    await db
      .insert(accountRequests)
      .values({ email: 'gone@example.com', ipHash: 'h' });

    const response = await remove(user.id, cookie);
    expect(response.status).toBe(200);
    expect(await db.select().from(users).where(eq(users.id, user.id))).toEqual(
      [],
    );
    expect(await findUserBySession(db, token)).toBeNull();
    expect(
      await db
        .select()
        .from(accountRequests)
        .where(eq(accountRequests.email, 'gone@example.com')),
    ).toEqual([]);
    expect(await verifyCredentials(db, 'gone', TEST_PASSWORD)).toBeNull();
  });

  it('never deletes an admin account', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'delboss2@example.com', 'admin');
    const other = await makeUser(db, 'keepadmin@example.com', 'admin');

    const response = await remove(other.user.id, cookie);
    expect(response.status).toBe(409);
    expect(
      await db.select().from(users).where(eq(users.id, other.user.id)),
    ).toHaveLength(1);
  });

  it('refuses anyone who is not an admin', async () => {
    const db = await getDb();
    const plain = await makeUser(db, 'notboss2@example.com');
    const target = await makeUser(db, 'target2@example.com');
    expect((await remove(target.user.id, plain.cookie)).status).toBe(403);
    expect(
      await db.select().from(users).where(eq(users.id, target.user.id)),
    ).toHaveLength(1);
  });
});
