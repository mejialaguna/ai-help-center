/** @jest-environment node */
import { env } from '@/env';
import { ADMIN_BUDGET_MULTIPLE } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import { teacherRequests } from '@/lib/db/schema';
import { listMyTeacherRequests } from '@/lib/teachers/request-queries';
import { TEACHER_SPEND, teacherSpentUsd } from '@/lib/teachers/requests';
import { addTo, peek, utcDay } from '@/lib/usage';
import { jsonRequest, makeUser, nextIp } from '@/test/server';

import { POST } from './route';

// The demo provider builds (AI_PROVIDER=mock): no paid call.
jest.mock('@/lib/email', () => ({
  sendEmail: jest.fn(() =>
    Promise.resolve({ sent: false, reason: 'not_configured' }),
  ),
}));

const urlOf = (id: string): string =>
  `http://localhost:3000/api/admin/teacher-requests/${id}`;

function decide(
  id: string,
  action: string,
  cookie?: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return POST(
    jsonRequest(
      urlOf(id),
      { action },
      { ...(cookie ? { cookie } : {}), ...headers },
    ),
    { params: Promise.resolve({ id }) },
  );
}

async function waiting(email: string): Promise<{ id: string; userId: string }> {
  const db = await getDb();
  const { user } = await makeUser(db, email);
  const [row] = await db
    .insert(teacherRequests)
    .values({
      userId: user.id,
      type: 'Economics',
      details: '',
      status: 'needs_approval',
      review: {
        decision: 'new',
        needsApproval: true,
        reason: 'Money.',
        spec: { name: 'Economics', focus: 'Markets and prices', notes: '' },
      },
    })
    .returning();
  return { id: row?.id ?? '', userId: user.id };
}

describe('POST /api/admin/teacher-requests/[id]', () => {
  it('builds the teacher when an admin approves', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'chief@example.com', 'admin');
    const { id, userId } = await waiting('econ@example.com');
    const response = await decide(id, 'approve', cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: 'building' });
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row).toMatchObject({ status: 'live', teacherSlug: 'economics' });
    expect((await decide(id, 'deny', cookie)).status).toBe(409);
  });

  it('refuses a non-admin, a bad body and an unknown request', async () => {
    const db = await getDb();
    const { cookie: userCookie } = await makeUser(db, 'learner@example.com');
    const { id } = await waiting('econ2@example.com');
    expect((await decide(id, 'approve', userCookie)).status).toBe(403);
    expect((await decide(id, 'approve')).status).toBe(403);
    const { cookie } = await makeUser(db, 'chief2@example.com', 'admin');
    expect((await decide(id, 'maybe', cookie)).status).toBe(400);
    expect((await decide('nope', 'approve', cookie)).status).toBe(400);
    expect(
      (await decide('00000000-0000-4000-8000-000000000000', 'deny', cookie))
        .status,
    ).toBe(404);
  });

  it('refuses another site, and a body that is not JSON, even from an admin', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'chief3@example.com', 'admin');
    const { id, userId } = await waiting('econ3@example.com');
    expect(
      (
        await decide(id, 'approve', cookie, {
          origin: 'https://evil.example',
        })
      ).status,
    ).toBe(403);
    const plain = new Request(urlOf(id), {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        'x-forwarded-for': nextIp(),
        cookie,
      },
      body: 'action=approve',
    });
    expect(
      (await POST(plain, { params: Promise.resolve({ id }) })).status,
    ).toBe(403);
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('needs_approval');
  });

  it('answers 429 when the teacher budget for admins is spent', async () => {
    const db = await getDb();
    const day = utcDay();
    const { cookie } = await makeUser(db, 'chief4@example.com', 'admin');
    const { id, userId } = await waiting('econ4@example.com');
    const extra =
      env.TEACHER_DAILY_BUDGET_USD * ADMIN_BUDGET_MULTIPLE -
      (await teacherSpentUsd(db, day));
    await addTo(db, TEACHER_SPEND, day, Math.round(extra * 1_000_000));
    try {
      expect((await decide(id, 'approve', cookie)).status).toBe(429);
    } finally {
      await addTo(db, TEACHER_SPEND, day, Math.round(-extra * 1_000_000));
    }
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('needs_approval');
  });

  it('answers 429 once the site has built all the teachers it may today', async () => {
    const db = await getDb();
    const day = utcDay();
    const { cookie } = await makeUser(db, 'chief5@example.com', 'admin');
    const { id, userId } = await waiting('econ5@example.com');
    const builds = await peek(db, 'teacher-builds', day);
    await addTo(db, 'teacher-builds', day, env.TEACHER_BUILDS_PER_DAY - builds);
    try {
      const response = await decide(id, 'approve', cookie);
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({
        error:
          'The site has built all the new teachers it may today. Try again tomorrow.',
      });
    } finally {
      await addTo(
        db,
        'teacher-builds',
        day,
        builds - env.TEACHER_BUILDS_PER_DAY,
      );
    }
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('needs_approval');
  });
});
