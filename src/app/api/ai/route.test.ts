/** @jest-environment node */
import { inspect } from 'node:util';

import { sql } from 'drizzle-orm';

import { env } from '@/env';
import { setTextCap } from '@/lib/admin';
import { chargePerson } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import {
  addTurn,
  createLesson,
  createSession,
  listTurns,
  switchLessonTeacher,
} from '@/lib/sources/sessions';
import { summarizeMetrics } from '@/lib/metrics';
import { utcDay } from '@/lib/usage';
import {
  createTeacher,
  listTeacherRecords,
  updateTeacher,
} from '@/lib/teachers/store';
import { teacherFieldsSchema } from '@/lib/teachers/validate';
import { makeUser } from '@/test/server';
import { DEMO_QUIZ } from '@/lib/ai/mock-provider';
import {
  MAX_ADMIN_LESSON_QUESTIONS,
  MAX_LESSON_FOLLOWUPS,
  MAX_LESSON_QUESTIONS,
  QUIZ_ME_MESSAGE,
} from '@/lib/ai/prompts';
import { OTHER_SUBJECT_REPLY } from '@/lib/ai/teachers';
import type { AiStreamEvent } from '@/lib/ai/types';

import { POST } from './route';

// These tests call the route handler in process, with the default mock
// provider. Nothing here opens a port or calls an API.

function post(body: unknown, ip: string): Promise<Response> {
  return POST(
    new Request('http://localhost/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': ip,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

async function readEvents(response: Response): Promise<AiStreamEvent[]> {
  const text = await response.text();
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AiStreamEvent);
}

const question = {
  kind: 'ask',
  slug: 'payment-reminders',
  question: 'When do reminders stop?',
};

describe('POST /api/ai', () => {
  it('rejects a body that is not valid', async () => {
    const tooShort = await post({ ...question, question: 'a' }, '10.0.0.1');
    const notJson = await post('not json', '10.0.0.1');
    const noKind = await post({ slug: 'payment-reminders' }, '10.0.0.1');

    expect(tooShort.status).toBe(400);
    expect(notJson.status).toBe(400);
    expect(noKind.status).toBe(400);
  });

  it('answers 404 for an article that does not exist', async () => {
    const response = await post({ kind: 'summary', slug: 'nope' }, '10.0.0.1');

    expect(response.status).toBe(404);
  });

  it('streams the answer as text lines, then one done line', async () => {
    const response = await post(question, '10.0.0.2');
    const events = await readEvents(response);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain(
      'application/x-ndjson',
    );

    const done = events.at(-1);
    if (done?.type !== 'done') {
      throw new Error('The last line must be the done event');
    }
    const streamed = events
      .slice(0, -1)
      .map((event) => (event.type === 'text' ? event.text : ''))
      .join('');
    expect(events.length).toBeGreaterThan(2);
    expect(streamed).toBe(
      'Reminders stop as soon as an invoice is marked paid or void.',
    );
    expect(done.outcome).toMatchObject({
      text: streamed,
      citations: [{ citedText: streamed, paragraph: 2 }],
      provider: 'mock',
      status: 'ok',
      answered: true,
      cached: false,
      degraded: false,
      costUsd: 0,
    });
  });

  // The response cache is shared by every test in this file, so each test
  // asks its own question. A shared question would make them depend on order.
  it('serves the same question from the cache the second time', async () => {
    const body = {
      kind: 'ask',
      slug: 'team-roles',
      question: 'Which role can only read?',
    };

    const first = await readEvents(await post(body, '10.0.0.3'));
    const second = await readEvents(
      await post(
        { ...body, question: ' which ROLE can only   read? ' },
        '10.0.0.3',
      ),
    );

    expect(first.at(-1)).toMatchObject({
      type: 'done',
      outcome: { cached: false },
    });
    expect(second.at(-1)).toMatchObject({
      type: 'done',
      outcome: { cached: true },
    });
    // A cache hit sends the whole answer in one text line.
    expect(second).toHaveLength(2);
  });

  it('blocks a visitor past the limit and counts it in the metrics', async () => {
    const body = {
      kind: 'ask',
      slug: 'export-data',
      question: 'Who is allowed to start an export?',
    };
    const ip = '10.0.0.4';
    for (let i = 0; i < env.AI_RATE_LIMIT_PER_MINUTE; i += 1) {
      const response = await post(body, ip);
      expect(response.status).toBe(200);
      await response.text();
    }

    const blocked = await post(body, ip);
    const otherVisitor = await post(body, '10.0.0.5');
    await otherVisitor.text();

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(otherVisitor.status).toBe(200);
    expect(summarizeMetrics().rateLimitedCount).toBe(1);
  });

  it('sets a visitor cookie and reports what is left today', async () => {
    const response = await post(
      { kind: 'summary', slug: 'export-data' },
      '192.0.2.50',
    );
    expect(response.headers.get('set-cookie')).toMatch(
      /^ahc_visitor=[0-9a-f-]{36};.*HttpOnly/,
    );
    const done = (await readEvents(response)).at(-1);
    expect(done).toMatchObject({
      type: 'done',
      usage: {
        kind: 'visitor',
        limit: env.ANON_DAILY_LIMIT,
        remaining: env.ANON_DAILY_LIMIT - 1,
      },
    });
  });

  it('refuses a visitor past the daily cap, even from new networks', async () => {
    const cookie = 'ahc_visitor=11111111-1111-4111-8111-111111111111';
    const summary = { kind: 'summary', slug: 'team-roles' };
    const send = (ip: string): Promise<Response> =>
      POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': ip,
            cookie,
          },
          body: JSON.stringify(summary),
        }),
      );

    for (let i = 0; i < env.ANON_DAILY_LIMIT; i += 1) {
      const response = await send(`198.18.0.${i + 1}`);
      expect(response.status).toBe(200);
      await response.text();
    }
    const blocked = await send('198.18.1.1');
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({
      code: 'cap_reached',
      usage: { remaining: 0, limit: env.ANON_DAILY_LIMIT },
    });
  });

  it.each([
    [
      'another site',
      { origin: 'https://evil.example', 'Content-Type': 'application/json' },
    ],
    ['no Origin header', { 'Content-Type': 'application/json' }],
    [
      'a plain-text body',
      { origin: 'http://localhost', 'Content-Type': 'text/plain' },
    ],
  ])(
    'refuses a request from %s before it counts anything',
    async (_, headers) => {
      const response = await POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: { ...headers, 'x-forwarded-for': '192.0.2.77' },
          body: JSON.stringify(question),
        }),
      );
      expect(response.status).toBe(403);
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );
});

describe('POST /api/ai with saved sessions', () => {
  const owner = '1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a';
  const stranger = '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a';
  const document = {
    title: 'Refund rules',
    paragraphs: ['You can refund a payment for up to 180 days.'],
    totalChars: 45,
    truncated: false,
  };

  function postAs(
    body: unknown,
    visitorId: string,
    ip: string,
  ): Promise<Response> {
    return POST(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': ip,
          cookie: `ahc_visitor=${visitorId}`,
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it('prints none of the question in the server log when its answer cannot be saved', async () => {
    const db = await getDb();
    const owner = 'c9c9c9c9-9999-4999-8999-999999999999';
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId: owner },
      {
        title: 'Refund rules',
        paragraphs: ['Refunds take 5 days.'],
        totalChars: 20,
        truncated: false,
      },
      { kind: 'text' },
    );
    const secret = 'made-up private words of a person';
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    // A real failed query: the table is not there for a moment.
    await db.execute(
      sql`alter table help_session_turns rename to gone_for_now`,
    );
    try {
      const response = await postAs(
        { kind: 'ask', slug: session.article.slug, question: secret },
        owner,
        '10.0.8.60',
      );
      // The reader still gets the answer.
      expect((await readEvents(response)).at(-1)?.type).toBe('done');
      const printed = log.mock.calls
        .map((call) => call.map((one) => inspect(one)).join(' '))
        .join('\n');
      expect(printed).toContain('Saving the answer failed');
      expect(printed).not.toContain(secret);
    } finally {
      log.mockRestore();
      await db.execute(
        sql`alter table gone_for_now rename to help_session_turns`,
      );
    }
  });

  it("answers 404 for another owner's session and uses none of the daily cap", async () => {
    const db = await getDb();
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId: owner },
      document,
      { kind: 'text' },
    );

    const refused = await postAs(
      { kind: 'summary', slug: session.article.slug },
      stranger,
      '10.0.9.1',
    );
    expect(refused.status).toBe(404);
    expect(await listTurns(db, session.id)).toHaveLength(0);

    // The stranger's first real request is still their first.
    const allowed = await postAs(
      { kind: 'summary', slug: 'payment-reminders' },
      stranger,
      '10.0.9.1',
    );
    const done = (await readEvents(allowed)).at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.usage?.used).toBe(1);
    }
  });

  it("saves a finished answer to the owner's session", async () => {
    const db = await getDb();
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId: owner },
      document,
      { kind: 'text' },
    );
    const response = await postAs(
      {
        kind: 'ask',
        slug: session.article.slug,
        question: 'How long can I refund a payment?',
      },
      owner,
      '10.0.9.2',
    );
    expect((await readEvents(response)).at(-1)?.type).toBe('done');
    expect(await listTurns(db, session.id)).toEqual([
      expect.objectContaining({
        kind: 'ask',
        question: 'How long can I refund a payment?',
        fallback: false,
      }),
    ]);
  });
});

describe('POST /api/ai with Learn lessons', () => {
  function postAs(
    body: unknown,
    visitorId: string,
    ip: string,
  ): Promise<Response> {
    return POST(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': ip,
          cookie: `ahc_visitor=${visitorId}`,
        },
        body: JSON.stringify(body),
      }),
    );
  }

  async function usedToday(visitorId: string, ip: string): Promise<number> {
    const done = (
      await readEvents(
        await postAs({ kind: 'summary', slug: 'team-roles' }, visitorId, ip),
      )
    ).at(-1);
    if (done?.type !== 'done' || !done.usage) {
      throw new Error('Expected a done line with usage');
    }
    return done.usage.used;
  }

  it('writes the lesson, saves it as the first turn, and refuses a second one', async () => {
    const owner = 'a1a1a1a1-1111-4111-8111-111111111111';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Photosynthesis',
    );
    const slug = lesson.article.slug;

    const events = await readEvents(
      await postAs({ kind: 'lesson', slug }, owner, '10.0.8.1'),
    );
    const done = events.at(-1);
    if (done?.type !== 'done') {
      throw new Error('The last line must be the done event');
    }
    expect(done.outcome.text).toContain('Photosynthesis');
    expect(done.outcome.citations).toEqual([]);
    expect(await listTurns(db, lesson.id)).toEqual([
      expect.objectContaining({
        kind: 'lesson',
        question: null,
        citedParagraphs: [],
        fallback: false,
      }),
    ]);

    const again = await postAs({ kind: 'lesson', slug }, owner, '10.0.8.1');
    expect(again.status).toBe(409);
    // The refused request used none of the cap: one lesson, then this.
    expect(await usedToday(owner, '10.0.8.1')).toBe(2);
  });

  it('answers a follow-up only after the lesson, and saves it as a question', async () => {
    const owner = 'a2a2a2a2-2222-4222-8222-222222222222';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Why the sky is blue',
    );
    const slug = lesson.article.slug;
    const followup = {
      kind: 'followup',
      slug,
      question: 'Why is a sunset red?',
    };

    const early = await postAs(followup, owner, '10.0.8.2');
    expect(early.status).toBe(409);

    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.2'));
    const done = (
      await readEvents(await postAs(followup, owner, '10.0.8.2'))
    ).at(-1);
    expect(done?.type).toBe('done');
    expect(await listTurns(db, lesson.id)).toEqual([
      expect.objectContaining({ kind: 'lesson' }),
      expect.objectContaining({
        kind: 'ask',
        question: 'Why is a sunset red?',
      }),
    ]);
  });

  it('takes a subject and a follow-up of 1,000 characters, and no more', async () => {
    const owner = 'a3a3a3a3-3333-4333-8333-333333333333';
    const db = await getDb();
    const subject = 'x'.repeat(1000);
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      subject,
    );
    expect(lesson.article.title).toBe(subject);
    const slug = lesson.article.slug;
    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.9'));

    const question = 'y'.repeat(1000);
    const answered = await postAs(
      { kind: 'followup', slug, question },
      owner,
      '10.0.8.9',
    );
    expect(answered.status).toBe(200);
    await readEvents(answered);
    expect((await listTurns(db, lesson.id)).at(-1)).toMatchObject({
      kind: 'ask',
      question,
    });

    const tooLong = await postAs(
      { kind: 'followup', slug, question: `${question}y` },
      owner,
      '10.0.8.9',
    );
    expect(tooLong.status).toBe(400);
  });

  it('refuses a follow-up when the whole chat is too long for the AI', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'longchat@example.com');
    await setTextCap(db, user.id, {
      questionMaxChars: null,
      subjectMaxChars: null,
      followupMaxChars: 500_000,
    });
    const lesson = await createLesson(
      db,
      { kind: 'user', userId: user.id },
      'Long chats',
    );
    const turn = {
      answer: 'An answer.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    };
    await addTurn(db, lesson.id, { ...turn, kind: 'lesson', question: null });
    const follow = (length: number): Promise<Response> =>
      POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': '10.0.8.50',
            cookie,
          },
          body: JSON.stringify({
            kind: 'followup',
            slug: lesson.article.slug,
            question: 'y'.repeat(length),
          }),
        }),
      );
    for (let index = 0; index < 3; index += 1) {
      await addTurn(db, lesson.id, {
        ...turn,
        kind: 'ask',
        question: 'z'.repeat(500_000),
      });
    }
    // The three questions, this one, the lesson and the prompt: over the most.
    const refused = await follow(500_000);
    expect(refused.status).toBe(409);
    const body = (await refused.json()) as { error: string; code?: string };
    expect(body.error).toMatch(/^This chat is too long for the AI\./);
    // Not `lesson_full`: a shorter question still works.
    expect(body.code).toBeUndefined();
    const shorter = await follow(400_000);
    expect(shorter.status).toBe(200);
    await readEvents(shorter);
  });

  it('keeps a question about an article at 300 characters', async () => {
    const response = await postAs(
      { kind: 'ask', slug: 'team-roles', question: 'x'.repeat(301) },
      'a4a4a4a4-4444-4444-8444-444444444444',
      '10.0.8.10',
    );
    expect(response.status).toBe(400);
  });

  it('holds each person to their own question limits, each place apart', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'ownlimits@example.com');
    await setTextCap(db, user.id, {
      questionMaxChars: 500,
      subjectMaxChars: null,
      followupMaxChars: 2000,
    });
    const send = (body: object, ip: string): Promise<Response> =>
      POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': ip,
            cookie,
          },
          body: JSON.stringify(body),
        }),
      );
    const ask = (length: number): Promise<Response> =>
      send(
        { kind: 'ask', slug: 'team-roles', question: 'x'.repeat(length) },
        '10.0.8.40',
      );
    const asked = await ask(500);
    expect(asked.status).toBe(200);
    await readEvents(asked);
    const refused = await ask(501);
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe(
      'Your question can have up to 500 characters.',
    );

    const lesson = await createLesson(
      db,
      { kind: 'user', userId: user.id },
      'Tides',
    );
    const slug = lesson.article.slug;
    await readEvents(await send({ kind: 'lesson', slug }, '10.0.8.41'));
    const follow = (length: number): Promise<Response> =>
      send(
        { kind: 'followup', slug, question: 'y'.repeat(length) },
        '10.0.8.41',
      );
    const answered = await follow(2000);
    expect(answered.status).toBe(200);
    await readEvents(answered);
    expect((await follow(2001)).status).toBe(400);
  });

  it('drops a General AI answer when another tab switched the teacher, and says so', async () => {
    const owner = 'a5a5a5a5-5555-4555-8555-555555555555';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Tides',
    );
    const slug = lesson.article.slug;
    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.3'));

    // Tab A's follow-up starts streaming; tab B switches before it ends.
    const streaming = await postAs(
      { kind: 'followup', slug, question: 'Why twice a day?' },
      owner,
      '10.0.8.3',
    );
    expect(
      await switchLessonTeacher(
        db,
        slug,
        { kind: 'visitor', visitorId: owner },
        'science',
      ),
    ).toBe('switched');

    const done = (await readEvents(streaming)).at(-1);
    if (done?.type !== 'done') {
      throw new Error('The last line must be the done event');
    }
    expect(done.teacherChanged).toBe(true);
    // Neither the General AI lesson nor its answer is kept.
    expect(await listTurns(db, lesson.id)).toEqual([]);
  });

  it('refuses a lesson for a page that shows the teacher another tab replaced', async () => {
    const owner = 'a7a7a7a7-7777-4777-8777-777777777777';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Tides',
    );
    const slug = lesson.article.slug;
    await readEvents(
      await postAs(
        { kind: 'lesson', slug, teacher: 'general' },
        owner,
        '10.0.8.7',
      ),
    );
    // Tab A switches: the session has no lesson until Science writes one.
    expect(
      await switchLessonTeacher(
        db,
        slug,
        { kind: 'visitor', visitorId: owner },
        'science',
      ),
    ).toBe('switched');

    // Tab B still shows General AI and clicks "Write the lesson again".
    const stale = await postAs(
      { kind: 'lesson', slug, teacher: 'general' },
      owner,
      '10.0.8.7',
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'teacher_changed' });
    expect(await listTurns(db, lesson.id)).toEqual([]);

    // A page from before English and History were removed still shows one
    // of them: it is told to reload too, not that its request is malformed.
    const retired = await postAs(
      { kind: 'lesson', slug, teacher: 'english' },
      owner,
      '10.0.8.7',
    );
    expect(retired.status).toBe(409);
    expect(await retired.json()).toMatchObject({ code: 'teacher_changed' });
    expect(await listTurns(db, lesson.id)).toEqual([]);

    // Tab A writes the Science lesson as usual.
    const fresh = (
      await readEvents(
        await postAs(
          { kind: 'lesson', slug, teacher: 'science' },
          owner,
          '10.0.8.7',
        ),
      )
    ).at(-1);
    expect(fresh?.type).toBe('done');
    expect(await listTurns(db, lesson.id)).toEqual([
      expect.objectContaining({ kind: 'lesson' }),
    ]);
  });

  it('refuses a question from a page that shows the teacher another tab replaced', async () => {
    const owner = 'a6a6a6a6-6666-4666-8666-666666666666';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Tides',
    );
    const slug = lesson.article.slug;
    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.6'));

    // Tab B switches, and the Science teacher writes the new lesson.
    expect(
      await switchLessonTeacher(
        db,
        slug,
        { kind: 'visitor', visitorId: owner },
        'science',
      ),
    ).toBe('switched');
    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.6'));
    const used = await usedToday(owner, '10.0.8.6');

    // Tab A still shows General AI's lesson.
    const stale = await postAs(
      {
        kind: 'followup',
        slug,
        question: 'Why twice a day?',
        teacher: 'general',
      },
      owner,
      '10.0.8.6',
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'teacher_changed' });
    // Refused before the cap: only the usage check itself was counted.
    expect(await usedToday(owner, '10.0.8.6')).toBe(used + 1);
    expect(await listTurns(db, lesson.id)).toEqual([
      expect.objectContaining({ kind: 'lesson' }),
    ]);

    // A page that shows the new teacher asks as usual.
    const fresh = (
      await readEvents(
        await postAs(
          {
            kind: 'followup',
            slug,
            question: 'Why twice a day?',
            teacher: 'science',
          },
          owner,
          '10.0.8.6',
        ),
      )
    ).at(-1);
    expect(fresh?.type).toBe('done');
  });

  it('saves a quiz answer with its quiz, and sends it back as part of the chat', async () => {
    const owner = 'a4b4c4d4-4444-4444-8444-444444444444';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Tides',
    );
    const slug = lesson.article.slug;
    await readEvents(await postAs({ kind: 'lesson', slug }, owner, '10.0.8.9'));

    const done = (
      await readEvents(
        await postAs(
          { kind: 'followup', slug, question: QUIZ_ME_MESSAGE },
          owner,
          '10.0.8.9',
        ),
      )
    ).at(-1);
    if (done?.type !== 'done') {
      throw new Error('The last line must be the done event');
    }
    expect(done.outcome.quiz).toEqual(DEMO_QUIZ);
    expect((await listTurns(db, lesson.id)).at(-1)).toMatchObject({
      kind: 'ask',
      question: QUIZ_ME_MESSAGE,
      quiz: DEMO_QUIZ,
    });
  });

  it(`refuses request ${MAX_LESSON_QUESTIONS + 1} of a lesson, the lesson counted, before it uses any cap`, async () => {
    const owner = 'a5b5c5d5-5555-4555-8555-555555555555';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Clouds',
    );
    const turn = {
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    };
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'lesson',
      question: null,
      answer: 'Clouds are water.',
    });
    for (let index = 0; index < MAX_LESSON_FOLLOWUPS; index += 1) {
      await addTurn(db, lesson.id, {
        ...turn,
        kind: 'ask',
        question: `Question ${index}?`,
        answer: 'An answer.',
      });
    }

    const full = await postAs(
      { kind: 'followup', slug: lesson.article.slug, question: 'One more?' },
      owner,
      '10.0.8.10',
    );
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({ code: 'lesson_full' });
    expect(await usedToday(owner, '10.0.8.10')).toBe(1);
  });

  it(`lets an admin ask past ${MAX_LESSON_QUESTIONS}, up to ${MAX_ADMIN_LESSON_QUESTIONS}`, async () => {
    const db = await getDb();
    const { user: admin, cookie } = await makeUser(
      db,
      'lesson-admin@example.com',
      'admin',
    );
    const lesson = await createLesson(
      db,
      { kind: 'user', userId: admin.id },
      'Rivers',
    );
    const turn = { citedParagraphs: [], status: 'ok', fallback: false };
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'lesson',
      question: null,
      answer: 'Rivers carry water.',
    });
    for (let index = 0; index < MAX_LESSON_FOLLOWUPS; index += 1) {
      await addTurn(db, lesson.id, {
        ...turn,
        kind: 'ask',
        question: `Question ${index}?`,
        answer: 'An answer.',
      });
    }

    const askOneMore = (): Promise<Response> =>
      POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': '10.0.8.30',
            cookie,
          },
          body: JSON.stringify({
            kind: 'followup',
            slug: lesson.article.slug,
            question: 'One more?',
          }),
        }),
      );
    const response = await askOneMore();
    expect(response.status).toBe(200);
    await response.text();

    // Fill the lesson to the admin's limit: the lesson and 99 follow-ups.
    const asked = (await listTurns(db, lesson.id)).filter(
      (turn) => turn.kind === 'ask',
    ).length;
    for (
      let index = asked;
      index < MAX_ADMIN_LESSON_QUESTIONS - 1;
      index += 1
    ) {
      await addTurn(db, lesson.id, {
        ...turn,
        kind: 'ask',
        question: `Later question ${index}?`,
        answer: 'An answer.',
      });
    }
    const full = await askOneMore();
    expect(full.status).toBe(409);
    expect(await full.json()).toMatchObject({
      code: 'lesson_full',
      error: expect.stringContaining(
        `all ${MAX_ADMIN_LESSON_QUESTIONS} of its questions`,
      ) as unknown,
    });
  });

  it('has a subject teacher turn away a question on another subject', async () => {
    const owner = 'a9b9c9d9-9999-4999-8999-999999999999';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'How do tides work?',
      { teacher: 'science' },
    );
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    const ask = async (text: string): Promise<AiStreamEvent | undefined> =>
      (
        await readEvents(
          await postAs(
            { kind: 'followup', slug: lesson.article.slug, question: text },
            owner,
            '10.0.8.40',
          ),
        )
      ).at(-1);

    expect(await ask('How do I solve 2x + 3 = 7?')).toMatchObject({
      type: 'done',
      outcome: { text: OTHER_SUBJECT_REPLY },
    });
    const onSubject = await ask('Why are there two tides a day?');
    expect(onSubject).toMatchObject({ type: 'done' });
    expect(onSubject?.type === 'done' ? onSubject.outcome.text : '').not.toBe(
      OTHER_SUBJECT_REPLY,
    );
  });

  it('teaches with the teacher as the database holds it: one made there, and one an admin turned off', async () => {
    const db = await getDb();
    const music = await createTeacher(
      db,
      {
        name: 'Music',
        focus: 'Notes, rhythm, and instruments',
        role: 'You are a music teacher. You know notes and rhythm. Your job is to help the student understand music.',
        steps: [
          'First, find the stuck point.',
          'Second, give a simple picture.',
          'Last, check the student. End with one small question for the student.',
        ],
        rules: ['Name each note the same way every time.'],
        example:
          'Student: "What is a beat?"\n\nReply:\n\nA beat is the steady pulse of a song.\n\nYour turn: clap a beat.',
        starters: [{ label: 'Beats', subject: 'What is a beat?' }],
        keywords: ['piano', 'rhythm'],
        icon: 'lesson',
        tone: 'teal',
      },
      { origin: 'admin', status: 'active' },
    );
    const { user: admin } = await makeUser(
      db,
      'ai-route-admin@example.com',
      'admin',
    );
    const science = (await listTeacherRecords(db)).find(
      (one) => one.slug === 'science',
    );
    const { id: _id, slug: _slug, status: _status, ...rest } = science ?? {};
    const scienceFields = teacherFieldsSchema.parse(rest);
    await updateTeacher(
      db,
      science?.id ?? '',
      scienceFields,
      'disabled',
      admin.id,
    );

    try {
      for (const [index, teacher] of [music.slug, 'science'].entries()) {
        const owner = `a8b8c8d8-888${index}-4888-8888-888888888888`;
        const lesson = await createLesson(
          db,
          { kind: 'visitor', visitorId: owner },
          'A lesson',
          { teacher },
        );
        await addTurn(db, lesson.id, {
          kind: 'lesson',
          question: null,
          answer: 'A first lesson.',
          citedParagraphs: [],
          status: 'ok',
          fallback: false,
        });
        const events = await readEvents(
          await postAs(
            {
              kind: 'followup',
              slug: lesson.article.slug,
              question: 'How do I solve 2x + 3 = 7?',
            },
            owner,
            `10.0.8.5${index}`,
          ),
        );
        // A subject teacher turns away a math question; General AI, the
        // fallback for a teacher the route could not find, would answer it.
        expect(events.at(-1)).toMatchObject({
          type: 'done',
          outcome: { text: OTHER_SUBJECT_REPLY },
        });
      }
    } finally {
      await updateTeacher(
        db,
        science?.id ?? '',
        scienceFields,
        'active',
        admin.id,
      );
    }
  });

  it('writes one lesson when two tabs ask at the same moment', async () => {
    const owner = 'a7a7a7a7-7777-4777-8777-777777777777';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Comets',
    );
    const body = { kind: 'lesson', slug: lesson.article.slug };

    const responses = await Promise.all([
      postAs(body, owner, '10.0.8.7'),
      postAs(body, owner, '10.0.8.7'),
    ]);
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([200, 409]);
    const busy = responses.find((response) => response.status === 409);
    expect(await busy?.json()).toMatchObject({ code: 'lesson_busy' });
    await Promise.all(
      responses
        .filter((response) => response.status === 200)
        .map((response) => response.text()),
    );

    expect(await listTurns(db, lesson.id)).toHaveLength(1);
    // Once it is written, the saved lesson answers the check instead.
    const written = await postAs(body, owner, '10.0.8.7');
    expect(written.status).toBe(409);
    expect(await written.json()).toMatchObject({ code: 'lesson_written' });
  });

  it('lets a lesson that was cut short be written again, and takes no follow-up on it', async () => {
    const owner = 'a8a8a8a8-8888-4888-8888-888888888888';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Glaciers',
    );
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'Glaciers are rivers of ice that',
      citedParagraphs: [],
      status: 'truncated',
      fallback: false,
    });
    const slug = lesson.article.slug;

    const followup = await postAs(
      { kind: 'followup', slug, question: 'How fast do they move?' },
      owner,
      '10.0.8.8',
    );
    expect(followup.status).toBe(409);

    const rewrite = await postAs({ kind: 'lesson', slug }, owner, '10.0.8.8');
    expect(rewrite.status).toBe(200);
    await rewrite.text();
  });

  it('lets a demo-mode lesson be written again', async () => {
    const owner = 'a3a3a3a3-3333-4333-8333-333333333333';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Volcanoes',
    );
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'A placeholder from demo mode.',
      citedParagraphs: [],
      status: 'ok',
      fallback: true,
    });

    const followup = await postAs(
      { kind: 'followup', slug: lesson.article.slug, question: 'Why?' },
      owner,
      '10.0.8.3',
    );
    expect(followup.status).toBe(409);

    const rewrite = await postAs(
      { kind: 'lesson', slug: lesson.article.slug },
      owner,
      '10.0.8.3',
    );
    expect(rewrite.status).toBe(200);
    expect((await readEvents(rewrite)).at(-1)?.type).toBe('done');
  });

  it('refuses article requests on a lesson and lesson requests on an article, with no cap used', async () => {
    const owner = 'a4a4a4a4-4444-4444-8444-444444444444';
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: owner },
      'Tides',
    );

    const summary = await postAs(
      { kind: 'summary', slug: lesson.article.slug },
      owner,
      '10.0.8.4',
    );
    const lessonOfArticle = await postAs(
      { kind: 'lesson', slug: 'payment-reminders' },
      owner,
      '10.0.8.4',
    );
    expect(summary.status).toBe(404);
    expect(lessonOfArticle.status).toBe(404);
    expect(await usedToday(owner, '10.0.8.4')).toBe(1);
  });

  it("answers 404 for another owner's lesson", async () => {
    const db = await getDb();
    const lesson = await createLesson(
      db,
      { kind: 'visitor', visitorId: 'a5a5a5a5-5555-4555-8555-555555555555' },
      'Gravity',
    );
    const response = await postAs(
      { kind: 'lesson', slug: lesson.article.slug },
      'a6a6a6a6-6666-4666-8666-666666666666',
      '10.0.8.5',
    );
    expect(response.status).toBe(404);
    expect(await listTurns(db, lesson.id)).toHaveLength(0);
  });
});

describe('POST /api/ai and the daily allowance', () => {
  it('refuses a visitor whose allowance is used, says so, and counts no request', async () => {
    const visitorId = 'b1b1b1b1-1111-4111-8111-111111111111';
    const ip = '10.0.7.1';
    const db = await getDb();
    // The route hashes the IP; charging the cookie key alone is enough,
    // since the highest of the two counters decides.
    await chargePerson(
      db,
      { kind: 'visitor', visitorId, ipHash: 'unused' },
      utcDay(),
      env.ANON_DAILY_BUDGET_USD,
    );

    const response = await POST(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': ip,
          cookie: `ahc_visitor=${visitorId}`,
        },
        body: JSON.stringify({ kind: 'summary', slug: 'export-data' }),
      }),
    );
    const payload = (await response.json()) as {
      error: string;
      code: string;
      usage: { reached: string; used: number; budgetRemainingUsd: number };
    };

    expect(response.status).toBe(429);
    expect(payload.code).toBe('cap_reached');
    expect(payload.error).toBe(
      `You have used today's $${env.ANON_DAILY_BUDGET_USD.toFixed(2)} AI allowance. It refills at midnight UTC, or sign in for more.`,
    );
    expect(payload.usage).toMatchObject({
      reached: 'budget',
      used: 0,
      budgetRemainingUsd: 0,
    });
  });
});
