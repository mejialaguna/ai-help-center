/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { env } from '@/env';
import { chargePerson } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { utcDay } from '@/lib/usage';
import {
  addTurn,
  createLesson,
  createSession,
  getSession,
  listSessions,
  listTurns,
} from '@/lib/sources/sessions';
import { makeUser } from '@/test/server';

import { DELETE, GET, PATCH } from './route';

const DOCUMENT = {
  title: 'Refund rules',
  paragraphs: ['Refunds take 5 days.'],
  totalChars: 20,
  truncated: false,
};

let ip = 0;

function call(
  method: 'PATCH' | 'DELETE',
  slug: string,
  cookie: string | undefined,
  options: { body?: unknown; origin?: string; ip?: string } = {},
): Promise<Response> {
  ip += 1;
  const request = new Request(`http://localhost/api/sessions/${slug}`, {
    method,
    headers: {
      origin: options.origin ?? 'http://localhost',
      'x-forwarded-for': options.ip ?? `203.0.113.${ip}`,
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

function read(slug: string, cookie: string | undefined): Promise<Response> {
  ip += 1;
  return GET(
    new Request(`http://localhost/api/sessions/${slug}`, {
      headers: {
        'x-forwarded-for': `203.0.113.${ip}`,
        ...(cookie ? { cookie } : {}),
      },
    }),
    { params: Promise.resolve({ slug }) },
  );
}

describe('/api/sessions/[slug]', () => {
  it('previews your own session, and nobody else’s', async () => {
    const db = await getDb();
    const { slug, owner, cookie } = await visitorSession();
    const session = await getSession(db, slug, owner);
    if (!session) {
      throw new Error('no session');
    }
    await addTurn(db, session.id, {
      kind: 'summary',
      question: null,
      answer: 'Refunds are quick.',
      citedParagraphs: [0],
      status: 'ok',
      fallback: false,
    });
    await addTurn(db, session.id, {
      kind: 'ask',
      question: 'How long?',
      answer: '5 days.',
      citedParagraphs: [0],
      status: 'ok',
      fallback: false,
    });

    const response = await read(slug, cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      overview: { kind: 'summary', text: 'Refunds are quick.' },
      questions: [
        { question: 'How long?', answer: '5 days.', quizQuestions: 0 },
      ],
    });

    const { cookie: other } = await makeUser(db, 'reader@example.com');
    expect((await read(slug, other)).status).toBe(404);
    expect((await read(slug, undefined)).status).toBe(404);
    expect((await read('Bad Slug', cookie)).status).toBe(404);
  });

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

  it('saves your own session to favorites and takes it out', async () => {
    const { slug, owner, cookie } = await visitorSession();
    const db = await getDb();
    expect(
      (await call('PATCH', slug, cookie, { body: { favorite: true } })).status,
    ).toBe(200);
    expect((await getSession(db, slug, owner))?.favorite).toBe(true);
    expect(
      (await call('PATCH', slug, cookie, { body: { favorite: false } })).status,
    ).toBe(200);
    expect((await getSession(db, slug, owner))?.favorite).toBe(false);
  });

  it('takes one change per request', async () => {
    const { slug, cookie } = await visitorSession();
    for (const body of [
      { name: 'x', favorite: true },
      { favorite: 'yes' },
      {},
    ]) {
      expect((await call('PATCH', slug, cookie, { body })).status).toBe(400);
    }
  });

  it('switches a General AI lesson to a subject teacher once', async () => {
    const db = await getDb();
    const visitorId = randomUUID();
    const owner: Owner = { kind: 'visitor', visitorId };
    const cookie = `ahc_visitor=${visitorId}`;
    const lesson = await createLesson(db, owner, 'Tides');
    const slug = lesson.article.slug;
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });

    // General AI is not a subject teacher to switch to.
    expect(
      (await call('PATCH', slug, cookie, { body: { teacher: 'general' } }))
        .status,
    ).toBe(400);
    expect(
      (await call('PATCH', slug, cookie, { body: { teacher: 'science' } }))
        .status,
    ).toBe(200);
    expect(await listTurns(db, lesson.id)).toEqual([]);

    const again = await call('PATCH', slug, cookie, {
      body: { teacher: 'math' },
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: 'teacher_locked' });
    expect((await getSession(db, slug, owner))?.source).toMatchObject({
      teacher: 'science',
    });
  });

  it('keeps the lesson when no new lesson can be written today', async () => {
    const db = await getDb();
    const visitorId = randomUUID();
    const owner: Owner = { kind: 'visitor', visitorId };
    const cookie = `ahc_visitor=${visitorId}`;
    const lesson = await createLesson(db, owner, 'Tides');
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    // The visitor's allowance for today is spent. Charging the cookie key
    // is enough: the highest of the cookie and IP counters decides.
    await chargePerson(
      db,
      { kind: 'visitor', visitorId, ipHash: 'unused' },
      utcDay(),
      env.ANON_DAILY_BUDGET_USD,
    );

    const response = await call('PATCH', lesson.article.slug, cookie, {
      body: { teacher: 'science' },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'switch_unavailable',
    });
    expect(await listTurns(db, lesson.id)).toHaveLength(1);
    expect(
      (await getSession(db, lesson.article.slug, owner))?.source,
    ).toMatchObject({ teacher: 'general' });
  });

  it('refuses a switch to a teacher that does not fit the subject', async () => {
    const db = await getDb();
    const visitorId = randomUUID();
    const owner: Owner = { kind: 'visitor', visitorId };
    const lesson = await createLesson(db, owner, 'Tides');
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    const response = await call(
      'PATCH',
      lesson.article.slug,
      `ahc_visitor=${visitorId}`,
      { body: { teacher: 'math' } },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'teacher_not_suggested',
    });
  });

  it('tells a page that offers a removed teacher to reload, and keeps the lesson', async () => {
    const db = await getDb();
    const visitorId = randomUUID();
    const owner: Owner = { kind: 'visitor', visitorId };
    const lesson = await createLesson(db, owner, 'The Berlin Wall');
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'A wall split a city.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    for (const teacher of ['history', 'english']) {
      const response = await call(
        'PATCH',
        lesson.article.slug,
        `ahc_visitor=${visitorId}`,
        { body: { teacher } },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: 'teacher_changed',
      });
    }
    expect(await listTurns(db, lesson.id)).toHaveLength(1);
    expect(
      (await getSession(db, lesson.article.slug, owner))?.source,
    ).toMatchObject({ teacher: 'general' });
  });

  it('answers 404 to a teacher switch on a page session or someone else’s lesson', async () => {
    const { slug, cookie } = await visitorSession();
    expect(
      (await call('PATCH', slug, cookie, { body: { teacher: 'science' } }))
        .status,
    ).toBe(404);
    const lesson = await createLesson(
      await getDb(),
      { kind: 'visitor', visitorId: randomUUID() },
      'Tides',
    );
    expect(
      (
        await call('PATCH', lesson.article.slug, cookie, {
          body: { teacher: 'science' },
        })
      ).status,
    ).toBe(404);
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
      expect(
        (await call('PATCH', slug, cookie, { body: { favorite: true } }))
          .status,
      ).toBe(404);
      expect((await call('DELETE', slug, cookie)).status).toBe(404);
    }
    expect((await listSessions(db, owner))[0]).toMatchObject({
      name: 'Refund rules',
      favorite: false,
    });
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

  it('rate limits changes per network', async () => {
    const { slug, cookie } = await visitorSession();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      const response = await call('PATCH', slug, cookie, {
        body: { name: `Name ${i}` },
        ip: '192.0.2.77',
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});
