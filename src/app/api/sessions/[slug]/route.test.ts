/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { getDb } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import {
  createSession,
  getSession,
  listSessions,
} from '@/lib/sources/sessions';
import { makeUser } from '@/test/server';

import { DELETE, PATCH } from './route';

const DOCUMENT = {
  title: 'Refund rules',
  paragraphs: ['Refunds take 5 days.'],
  totalChars: 20,
  truncated: false,
};

function call(
  method: 'PATCH' | 'DELETE',
  slug: string,
  cookie: string | undefined,
  options: { body?: unknown; origin?: string } = {},
): Promise<Response> {
  const request = new Request(`http://localhost/api/sessions/${slug}`, {
    method,
    headers: {
      origin: options.origin ?? 'http://localhost',
      ...(options.body === undefined
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
    },
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
  const context = { params: Promise.resolve({ slug }) };
  return method === 'PATCH'
    ? PATCH(request, context)
    : DELETE(request, context);
}

async function visitorSession(): Promise<{
  slug: string;
  owner: Owner;
  cookie: string;
}> {
  const visitorId = randomUUID();
  const owner: Owner = { kind: 'visitor', visitorId };
  const session = await createSession(await getDb(), owner, DOCUMENT, {
    kind: 'text',
  });
  return {
    slug: session.article.slug,
    owner,
    cookie: `ahc_visitor=${visitorId}`,
  };
}

describe('/api/sessions/[slug]', () => {
  it('renames your own session', async () => {
    const { slug, owner, cookie } = await visitorSession();
    const response = await call('PATCH', slug, cookie, {
      body: { name: 'My refunds' },
    });
    expect(response.status).toBe(200);
    expect((await listSessions(await getDb(), owner))[0]?.name).toBe(
      'My refunds',
    );
  });

  it('deletes your own session', async () => {
    const { slug, owner, cookie } = await visitorSession();
    expect((await call('DELETE', slug, cookie)).status).toBe(200);
    expect(await getSession(await getDb(), slug, owner)).toBeUndefined();
  });

  it('answers 404 for someone else’s session and changes nothing', async () => {
    const db = await getDb();
    const { slug, owner } = await visitorSession();
    const { cookie: userCookie } = await makeUser(db, 'other@example.com');
    for (const cookie of [
      undefined,
      `ahc_visitor=${randomUUID()}`,
      userCookie,
    ]) {
      expect(
        (await call('PATCH', slug, cookie, { body: { name: 'x' } })).status,
      ).toBe(404);
      expect((await call('DELETE', slug, cookie)).status).toBe(404);
    }
    expect((await listSessions(db, owner))[0]?.name).toBe('Refund rules');
  });

  it('refuses another site, a bad slug and a long name', async () => {
    const { slug, cookie } = await visitorSession();
    expect(
      (await call('DELETE', slug, cookie, { origin: 'https://evil.example' }))
        .status,
    ).toBe(403);
    expect((await call('DELETE', "x' OR 1=1", cookie)).status).toBe(404);
    expect(
      (await call('PATCH', slug, cookie, { body: { name: 'x'.repeat(81) } }))
        .status,
    ).toBe(400);
  });
});
