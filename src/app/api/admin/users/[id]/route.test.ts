/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { listUsers } from '@/lib/admin';
import { findUserBySession, verifyCredentials } from '@/lib/auth';
import { chargePerson, consumeAiRequest } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import { accountRequests, users } from '@/lib/db/schema';
import { env } from '@/env';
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

describe('PATCH /api/admin/users/[id] with a file upload cap', () => {
  const MB = 1024 * 1024;
  const cap = (over: object = {}): object => ({
    uploadCapped: true,
    uploadMaxBytes: 10 * MB,
    uploadMaxChars: 50_000,
    ...over,
  });

  function setCap(
    id: string,
    uploadCap: unknown,
    cookie?: string,
  ): Promise<Response> {
    return PATCH(
      jsonRequest(url(id), { uploadCap }, cookie ? { cookie } : {}),
      { params: Promise.resolve({ id }) },
    );
  }

  it('sets one user’s cap, turns it off, and goes back to the default', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'capboss@example.com', 'admin');
    const { user, token } = await makeUser(db, 'capuser@example.com');
    const other = await makeUser(db, 'capother@example.com');

    const response = await setCap(user.id, cap(), cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ uploadCap: cap() });
    expect(await findUserBySession(db, token)).toMatchObject(cap());
    expect(
      (await listUsers(db, '2026-12-22')).find((p) => p.id === user.id),
    ).toMatchObject(cap());

    // Off: the sizes stay, for when it is on again.
    const off = cap({ uploadCapped: false });
    expect((await setCap(user.id, off, cookie)).status).toBe(200);
    expect(await findUserBySession(db, token)).toMatchObject(off);

    const none = cap({ uploadMaxBytes: null, uploadMaxChars: null });
    expect((await setCap(user.id, none, cookie)).status).toBe(200);
    expect(await findUserBySession(db, token)).toMatchObject(none);
    expect(await findUserBySession(db, other.token)).toMatchObject(none);
  });

  it('sets an admin’s cap too, their own or another admin’s', async () => {
    const db = await getDb();
    const own = await makeUser(db, 'capboss3@example.com', 'admin');
    const other = await makeUser(db, 'capboss4@example.com', 'admin');
    for (const { user, token } of [own, other]) {
      expect((await setCap(user.id, cap(), own.cookie)).status).toBe(200);
      expect(await findUserBySession(db, token)).toMatchObject(cap());
    }
  });

  it('refuses a bad size, an unknown account, and anyone who is not an admin', async () => {
    const db = await getDb();
    const { cookie, user: admin } = await makeUser(
      db,
      'capboss2@example.com',
      'admin',
    );
    const plain = await makeUser(db, 'capuser2@example.com');

    for (const bad of [
      cap({ uploadMaxBytes: 25 * MB + 1 }),
      cap({ uploadMaxBytes: 0 }),
      cap({ uploadMaxBytes: 1.5 * MB + 0.5 }),
      cap({ uploadMaxChars: 500_001 }),
      cap({ uploadMaxChars: 999 }),
      cap({ uploadCapped: 'no' }),
      cap({ role: 'admin' }),
      { uploadCapped: false },
    ]) {
      expect((await setCap(plain.user.id, bad, cookie)).status).toBe(400);
    }
    expect((await setCap(randomUUID(), cap(), cookie)).status).toBe(404);
    expect((await setCap(admin.id, cap(), plain.cookie)).status).toBe(403);
    expect((await setCap(plain.user.id, cap(), plain.cookie)).status).toBe(403);
    expect((await setCap(plain.user.id, cap())).status).toBe(403);
    expect(await findUserBySession(db, plain.token)).toMatchObject({
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: null,
    });
  });
});

describe('PATCH /api/admin/users/[id] with text limits', () => {
  const NONE = {
    questionMaxChars: null,
    subjectMaxChars: null,
    followupMaxChars: null,
  };

  function setText(
    id: string,
    textCap: unknown,
    cookie?: string,
  ): Promise<Response> {
    return PATCH(jsonRequest(url(id), { textCap }, cookie ? { cookie } : {}), {
      params: Promise.resolve({ id }),
    });
  }

  it('sets each limit apart, for a user and for an admin', async () => {
    const db = await getDb();
    const boss = await makeUser(db, 'textboss@example.com', 'admin');
    const plain = await makeUser(db, 'textuser@example.com');
    const other = await makeUser(db, 'textother@example.com');
    const cap = { ...NONE, questionMaxChars: 500, followupMaxChars: 500_000 };
    for (const { user, token } of [plain, boss]) {
      const response = await setText(user.id, cap, boss.cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ textCap: cap });
      expect(await findUserBySession(db, token)).toMatchObject(cap);
      expect(
        (await listUsers(db, '2026-12-22')).find((p) => p.id === user.id),
      ).toMatchObject(cap);
    }
    expect(await findUserBySession(db, other.token)).toMatchObject(NONE);

    expect((await setText(plain.user.id, NONE, boss.cookie)).status).toBe(200);
    expect(await findUserBySession(db, plain.token)).toMatchObject(NONE);
  });

  it('refuses a bad number, an unknown account, and anyone who is not an admin', async () => {
    const db = await getDb();
    const boss = await makeUser(db, 'textboss2@example.com', 'admin');
    const plain = await makeUser(db, 'textuser2@example.com');
    for (const bad of [
      { ...NONE, questionMaxChars: 149 },
      { ...NONE, subjectMaxChars: 500_001 },
      { ...NONE, followupMaxChars: 200.5 },
      { ...NONE, role: 'admin' },
      { questionMaxChars: 500 },
    ]) {
      expect((await setText(plain.user.id, bad, boss.cookie)).status).toBe(400);
    }
    expect((await setText(randomUUID(), NONE, boss.cookie)).status).toBe(404);
    const cap = { ...NONE, questionMaxChars: 500 };
    expect((await setText(plain.user.id, cap, plain.cookie)).status).toBe(403);
    expect((await setText(plain.user.id, cap)).status).toBe(403);
    expect(await findUserBySession(db, plain.token)).toMatchObject(NONE);
  });
});

describe('PATCH /api/admin/users/[id] with a daily allowance', () => {
  const DAY = '2026-12-17';

  function setBudget(
    id: string,
    dailyBudgetUsd: unknown,
    cookie?: string,
  ): Promise<Response> {
    return PATCH(
      jsonRequest(url(id), { dailyBudgetUsd }, cookie ? { cookie } : {}),
      { params: Promise.resolve({ id }) },
    );
  }

  it('raises one user to $5, which refills today at once, and goes back to the default', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'budgetboss@example.com', 'admin');
    const { user } = await makeUser(db, 'budgetuser@example.com');
    await chargePerson(
      db,
      { kind: 'user', user, ipHash: 'x' },
      DAY,
      env.USER_DAILY_BUDGET_USD,
    );

    const response = await setBudget(user.id, 5, cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ dailyBudgetUsd: 5 });

    const row = (await listUsers(db, DAY)).find((p) => p.id === user.id);
    expect(row).toMatchObject({
      dailyBudgetUsd: 5,
      customBudget: true,
      spentTodayUsd: env.USER_DAILY_BUDGET_USD,
    });
    // The user's next sign-in carries the new allowance.
    const [stored] = await db.select().from(users).where(eq(users.id, user.id));
    const fresh = {
      ...user,
      dailyBudgetMicroUsd: stored?.dailyBudgetMicroUsd ?? null,
    };
    const next = await consumeAiRequest(
      db,
      { kind: 'user', user: fresh, ipHash: 'x' },
      DAY,
    );
    expect(next.allowed).toBe(true);
    expect(next.usage.budgetRemainingUsd).toBeCloseTo(
      5 - env.USER_DAILY_BUDGET_USD,
    );

    expect((await setBudget(user.id, null, cookie)).status).toBe(200);
    expect(
      (await listUsers(db, DAY)).find((p) => p.id === user.id),
    ).toMatchObject({
      dailyBudgetUsd: env.USER_DAILY_BUDGET_USD,
      customBudget: false,
    });
  });

  it('refuses a bad amount, an admin account, and anyone who is not an admin', async () => {
    const db = await getDb();
    const { cookie, user: admin } = await makeUser(
      db,
      'budgetboss2@example.com',
      'admin',
    );
    const { user, cookie: userCookie } = await makeUser(
      db,
      'budgetuser2@example.com',
    );

    for (const bad of [-1, 1000.01, 1.234, '5', true]) {
      expect((await setBudget(user.id, bad, cookie)).status).toBe(400);
    }
    expect((await setBudget(user.id, 2.5, cookie)).status).toBe(200);
    expect((await setBudget(admin.id, 5, cookie)).status).toBe(409);
    expect((await setBudget(user.id, 50, userCookie)).status).toBe(403);
    expect((await setBudget(user.id, 50)).status).toBe(403);
  });
});
