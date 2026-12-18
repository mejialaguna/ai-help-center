/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { findUserBySession, verifyCredentials } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { createSession, getSession } from '@/lib/sources/sessions';
import { jsonRequest, makeUser, TEST_PASSWORD } from '@/test/server';

import { POST } from './route';

const URL = 'http://localhost/api/auth/password';

describe('POST /api/auth/password', () => {
  it('needs a signed-in user', async () => {
    const response = await POST(
      jsonRequest(URL, {
        currentPassword: 'x',
        newPassword: 'a long new password',
      }),
    );
    expect(response.status).toBe(401);
  });

  it('replaces a temporary password', async () => {
    const db = await getDb();
    const { cookie, token, user } = await makeUser(
      db,
      'new@example.com',
      'user',
      {
        mustChangePassword: true,
      },
    );
    const response = await POST(
      jsonRequest(
        URL,
        { currentPassword: TEST_PASSWORD, newPassword: 'a long new password' },
        { cookie },
      ),
    );
    expect(response.status).toBe(200);
    expect(await findUserBySession(db, token)).toMatchObject({
      mustChangePassword: false,
    });
    expect(
      await verifyCredentials(db, user.username ?? '', 'a long new password'),
    ).not.toBeNull();
  });

  it('refuses a short new password and a wrong current one', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'rules@example.com');
    const short = await POST(
      jsonRequest(
        URL,
        { currentPassword: TEST_PASSWORD, newPassword: 'short' },
        { cookie },
      ),
    );
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({
      error: 'New password: Use at least 12 characters.',
    });
    const wrong = await POST(
      jsonRequest(
        URL,
        {
          currentPassword: 'not the password',
          newPassword: 'a long new password',
        },
        { cookie },
      ),
    );
    expect(wrong.status).toBe(400);
  });

  it('limits wrong current passwords like sign-in', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'stolen@example.com');
    for (let i = 0; i < 10; i += 1) {
      const response = await POST(
        jsonRequest(
          URL,
          { currentPassword: `guess ${i}`, newPassword: 'a long new password' },
          { cookie },
        ),
      );
      expect(response.status).toBe(400);
    }
    const locked = await POST(
      jsonRequest(
        URL,
        { currentPassword: TEST_PASSWORD, newPassword: 'a long new password' },
        { cookie },
      ),
    );
    expect(locked.status).toBe(429);
  });

  it('refuses to replace an expired temporary password', async () => {
    const db = await getDb();
    const { cookie, user } = await makeUser(db, 'stale@example.com', 'user', {
      mustChangePassword: true,
    });
    await db
      .update(users)
      .set({ temporaryPasswordExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id));
    const response = await POST(
      jsonRequest(
        URL,
        { currentPassword: TEST_PASSWORD, newPassword: 'a long new password' },
        { cookie },
      ),
    );
    expect(response.status).toBe(403);
    expect(
      await verifyCredentials(db, 'stale', 'a long new password'),
    ).toBeNull();
  });

  it('moves this browser’s sessions to the user who replaces a temporary password', async () => {
    const db = await getDb();
    const { cookie, user } = await makeUser(db, 'newbie@example.com', 'user', {
      mustChangePassword: true,
    });
    const visitorId = '7b3e2d4f-0c8e-4f6a-9b2c-3d4e5f6a7b8c';
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId },
      {
        title: 'Notes',
        paragraphs: ['A note.'],
        totalChars: 7,
        truncated: false,
      },
      { kind: 'text' },
    );
    const response = await POST(
      jsonRequest(
        URL,
        { currentPassword: TEST_PASSWORD, newPassword: 'a long new password' },
        { cookie: `${cookie}; ahc_visitor=${visitorId}` },
      ),
    );
    expect(response.status).toBe(200);
    expect(
      await getSession(db, session.article.slug, {
        kind: 'user',
        userId: user.id,
      }),
    ).toBeDefined();
  });
});
