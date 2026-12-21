/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';
import { getDb } from '@/lib/db/client';
import { teachers } from '@/lib/db/schema';
import { findActiveTeacher, listTeacherRecords } from '@/lib/teachers/store';
import { makeUser, nextIp } from '@/test/server';

import { GET } from './versions/route';
import { PATCH } from './route';

const ORIGIN = 'http://localhost:3000';

function patch(
  id: string,
  body: unknown,
  cookie?: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return PATCH(
    new Request(`${ORIGIN}/api/admin/teachers/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        origin: ORIGIN,
        'x-forwarded-for': nextIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function versions(id: string, cookie?: string): Promise<Response> {
  return GET(
    new Request(`${ORIGIN}/api/admin/teachers/${id}/versions`, {
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

function fieldsOf(slug: string): Record<string, unknown> {
  const teacher = BUILT_IN_TEACHERS.find((one) => one.slug === slug);
  if (!teacher) {
    throw new Error('no teacher');
  }
  const { slug: _slug, version: _version, ...fields } = teacher;
  return { ...fields, status: 'active' };
}

async function idOf(slug: string): Promise<string> {
  const db = await getDb();
  await listTeacherRecords(db);
  const [row] = await db.select().from(teachers).where(eq(teachers.slug, slug));
  return row?.id ?? '';
}

describe('PATCH /api/admin/teachers/[id]', () => {
  it("saves an admin's edit as a new version", async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'admin1@example.com', 'admin');
    const id = await idOf('reading');
    const response = await patch(
      id,
      {
        ...fieldsOf('reading'),
        focus: 'Stories and poems',
        status: 'disabled',
      },
      cookie,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      teacher: { slug: 'reading', focus: 'Stories and poems' },
      version: 2,
    });
    expect(await findActiveTeacher(db, 'reading')).toBeUndefined();

    const listed = await versions(id, cookie);
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as {
      versions: { version: number; createdByName: string | null }[];
    };
    expect(body.versions.map((version) => version.version)).toEqual([2, 1]);
    expect(body.versions[0]?.createdByName).toBe('admin1');
  });

  it('names the field that breaks a limit', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'admin2@example.com', 'admin');
    const response = await patch(
      await idOf('math'),
      { ...fieldsOf('math'), role: 'Visit https://example.com' },
      cookie,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'role: No links.' });
  });

  it('refuses a non-admin, a bad id, and an unknown teacher', async () => {
    const db = await getDb();
    const { cookie: userCookie } = await makeUser(db, 'plain@example.com');
    const id = await idOf('science');
    expect((await patch(id, fieldsOf('science'), userCookie)).status).toBe(403);
    expect((await patch(id, fieldsOf('science'))).status).toBe(403);
    expect((await versions(id, userCookie)).status).toBe(403);
    const { cookie } = await makeUser(db, 'admin3@example.com', 'admin');
    expect(
      (await patch('not-a-uuid', fieldsOf('science'), cookie)).status,
    ).toBe(400);
    expect(
      (
        await patch(
          '00000000-0000-4000-8000-000000000000',
          fieldsOf('science'),
          cookie,
        )
      ).status,
    ).toBe(404);
  });

  it('refuses another site, and a body that is not JSON, even from an admin', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'admin4@example.com', 'admin');
    const id = await idOf('writing');
    const edit = { ...fieldsOf('writing'), focus: 'Changed by another site' };
    expect(
      (await patch(id, edit, cookie, { origin: 'https://evil.example' }))
        .status,
    ).toBe(403);
    expect(
      (await patch(id, edit, cookie, { 'Content-Type': 'text/plain' })).status,
    ).toBe(403);
    expect((await findActiveTeacher(db, 'writing'))?.focus).toBe(
      fieldsOf('writing').focus,
    );
  });
});
