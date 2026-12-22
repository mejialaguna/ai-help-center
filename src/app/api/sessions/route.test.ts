/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { setTextCap, setUploadCap } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { helpSessions, usageDaily } from '@/lib/db/schema';
import type { Owner } from '@/lib/owner';
import { fetchPage, PageFetchError } from '@/lib/sources/fetch-page';
import type * as FetchPageModule from '@/lib/sources/fetch-page';
import {
  addTurn,
  createSession,
  getSession,
  listTurns,
  MAX_NEW_SESSIONS_PER_DAY,
} from '@/lib/sources/sessions';
import { utcDay } from '@/lib/usage';
import { makeUser } from '@/test/server';
import {
  createTeacher,
  listTeacherRecords,
  updateTeacher,
} from '@/lib/teachers/store';
import { forgetSuggestions, suggestTeacherFor } from '@/lib/teachers/suggest';
import type * as SuggestModule from '@/lib/teachers/suggest';
import { teacherFieldsSchema } from '@/lib/teachers/validate';
import type { TeacherFields } from '@/lib/teachers/validate';
import type { AiStreamEvent } from '@/lib/ai/types';

import { POST as askAi } from '../ai/route';
import { GET, POST } from './route';

// The real suggestion (the demo router); a test can swap one answer.
jest.mock('@/lib/teachers/suggest', () => {
  const actual = jest.requireActual<typeof SuggestModule>(
    '@/lib/teachers/suggest',
  );
  return { ...actual, suggestTeacherFor: jest.fn(actual.suggestTeacherFor) };
});
const suggestMock = jest.mocked(suggestTeacherFor);

// The real page fetch; a test can swap one answer, so no test needs the
// network to see how the route answers a failed fetch.
jest.mock('@/lib/sources/fetch-page', () => {
  const actual = jest.requireActual<typeof FetchPageModule>(
    '@/lib/sources/fetch-page',
  );
  return { ...actual, fetchPage: jest.fn(actual.fetchPage) };
});
const fetchPageMock = jest.mocked(fetchPage);

// The remembered router answers live in the module: each test starts empty,
// so no test gets an answer another test's subject left behind.
beforeEach(() => {
  forgetSuggestions();
});

// The route handler runs in process. Text sessions need no network. The URL
// tests use addresses the guard blocks before any connection.

const TEXT = `Refund rules

You can refund a payment for up to 180 days after it was made.

A credit note lowers what the customer owes on future invoices.`;

let ip = 0;

const MUSIC: TeacherFields = {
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
};

/** Turns a built-in teacher off for one test, and back on after it. */
async function withTeacherOff(
  slug: string,
  test: () => Promise<void>,
): Promise<void> {
  const db = await getDb();
  const { user: admin } = await makeUser(
    db,
    `off-${slug}@example.com`,
    'admin',
  );
  const record = (await listTeacherRecords(db)).find(
    (one) => one.slug === slug,
  );
  if (!record) {
    throw new Error(`no teacher ${slug}`);
  }
  const { id: _id, slug: _slug, status: _status, ...rest } = record;
  const fields = teacherFieldsSchema.parse(rest);
  await updateTeacher(db, record.id, fields, 'disabled', admin.id);
  try {
    await test();
  } finally {
    await updateTeacher(db, record.id, fields, 'active', admin.id);
  }
}

function post(
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  ip += 1;
  return POST(
    new Request('http://localhost/api/sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': `203.0.113.${ip}`,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function errorOf(response: Response): Promise<string> {
  return ((await response.json()) as { error: string }).error;
}

/** The visitor cookie a response set, as a Cookie header and an owner. */
function visitorOf(response: Response): { cookie: string; owner: Owner } {
  const match = /ahc_visitor=([0-9a-f-]{36})/.exec(
    response.headers.get('set-cookie') ?? '',
  );
  if (!match?.[1]) {
    throw new Error('no visitor cookie');
  }
  return {
    cookie: `ahc_visitor=${match[1]}`,
    owner: { kind: 'visitor', visitorId: match[1] },
  };
}

function ask(slug: string, cookie?: string): Promise<Response> {
  return askAi(
    new Request('http://localhost/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': `198.51.100.${ip}`,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify({
        kind: 'ask',
        slug,
        question: 'How long can I refund a payment?',
      }),
    }),
  );
}

describe('POST /api/sessions', () => {
  it('saves pasted text as a session for this browser, and the AI route reads it', async () => {
    const response = await post({ type: 'text', text: TEXT });
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    expect(slug).toMatch(/^refund-rules-[0-9a-f]{12}$/);
    const { cookie, owner } = visitorOf(response);

    const db = await getDb();
    const session = await getSession(db, slug, owner);
    expect(session?.source).toEqual({ kind: 'text' });
    expect(session?.article.title).toBe('Refund rules');
    expect(session?.article.paragraphs).toHaveLength(2);
    const hours =
      ((session?.expiresAt.getTime() ?? 0) -
        (session?.createdAt.getTime() ?? 0)) /
      3_600_000;
    expect(hours).toBe(24);

    const answer = await ask(slug, cookie);
    const events = (await answer.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as AiStreamEvent);
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.outcome.citations[0]?.paragraph).toBe(0);
    }

    // The question and its answer are saved with the session.
    const turns = await listTurns(db, session?.id ?? '');
    expect(turns).toEqual([
      expect.objectContaining({
        kind: 'ask',
        question: 'How long can I refund a payment?',
        citedParagraphs: [0],
      }),
    ]);
  });

  it('does not open a session for another browser', async () => {
    const response = await post({ type: 'text', text: TEXT });
    const { slug } = (await response.json()) as { slug: string };
    const { owner } = visitorOf(response);

    const stranger = await ask(slug);
    expect(stranger.status).toBe(404);
    const other = await ask(
      slug,
      'ahc_visitor=00000000-0000-4000-8000-000000000000',
    );
    expect(other.status).toBe(404);
    // Nothing was saved for them.
    const db = await getDb();
    const session = await getSession(db, slug, owner);
    expect(await listTurns(db, session?.id ?? '')).toHaveLength(0);
  });

  it('deletes expired sessions when a new one is made', async () => {
    const db = await getDb();
    const owner: Owner = {
      kind: 'visitor',
      visitorId: '8c4f3e5a-1d9f-4a7b-8c3d-4e5f6a7b8c9d',
    };
    const old = await createSession(
      db,
      owner,
      {
        title: 'Old',
        paragraphs: ['Old text.'],
        totalChars: 9,
        truncated: false,
      },
      { kind: 'text' },
      { now: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
    );
    await addTurn(db, old.id, {
      kind: 'summary',
      question: null,
      answer: 'Old answer.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    // Cleanup runs at most once an hour per process; start fresh.
    (globalThis as { __lastCleanup?: number }).__lastCleanup = undefined;

    expect((await post({ type: 'text', text: TEXT })).status).toBe(201);
    const rows = await db
      .select()
      .from(helpSessions)
      .where(eq(helpSessions.id, old.id));
    expect(rows).toHaveLength(0);
    expect(await listTurns(db, old.id)).toHaveLength(0);
  });

  it('accepts text over the AI limit, keeps the start, and says so', async () => {
    const paragraph = 'Refunds go back to the card that paid. '
      .repeat(25)
      .trim();
    const text = Array.from({ length: 30 }, () => paragraph).join('\n\n');
    expect(text.length).toBeGreaterThan(20_000);

    const response = await post({ type: 'text', text });
    expect(response.status).toBe(201);
    const { slug, partial } = (await response.json()) as {
      slug: string;
      partial: boolean;
    };
    expect(partial).toBe(true);
    const session = await getSession(
      await getDb(),
      slug,
      visitorOf(response).owner,
    );
    const limits = session?.limits;
    expect(limits?.totalChars).toBe(text.length);
    expect(limits?.keptChars).toBeLessThanOrEqual(20_000);
    expect(limits?.pageCut).toBe(false);
  });

  it('cuts pasted text at this person’s own character limit', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'pastecap@example.com');
    const admin = await makeUser(db, 'pasteboss@example.com', 'admin');
    const paragraph = 'Refunds go back to the card that paid. '
      .repeat(25)
      .trim();
    const paste = (length: number): string =>
      Array.from({ length: Math.ceil(length / 976) }, () => paragraph)
        .join('\n\n')
        .slice(0, length)
        .trim();
    const kept = async (
      text: string,
      userId: string,
      header: string,
    ): Promise<{ partial: boolean; chars: number }> => {
      const response = await post({ type: 'text', text }, { cookie: header });
      expect(response.status).toBe(201);
      const { slug, partial } = (await response.json()) as {
        slug: string;
        partial: boolean;
      };
      const session = await getSession(db, slug, { kind: 'user', userId });
      return { partial, chars: session?.limits.keptChars ?? 0 };
    };

    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: 5000,
    });
    const lowered = await kept(paste(10_000), user.id, cookie);
    expect(lowered.partial).toBe(true);
    expect(lowered.chars).toBeLessThanOrEqual(5000);
    expect(lowered.chars).toBeGreaterThan(3500);

    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: 50_000,
    });
    const long = paste(45_000);
    expect(await kept(long, user.id, cookie)).toEqual({
      partial: false,
      chars: long.length,
    });

    // An admin with nothing set has the site's safety limit, 500,000. Text
    // past it is still accepted and cut, with a warning on the page.
    const most = await kept(paste(550_000), admin.user.id, admin.cookie);
    expect(most.partial).toBe(true);
    expect(most.chars).toBeLessThanOrEqual(500_000);
    expect(most.chars).toBeGreaterThan(498_000);
  });

  it('refuses text that is too short', async () => {
    const response = await post({ type: 'text', text: 'Too short.' });
    expect(response.status).toBe(400);
  });

  it('refuses a body that is too large before it parses it', async () => {
    const response = await post(
      { type: 'text', text: TEXT },
      { 'content-length': String(3 * 1024 * 1024 + 1) },
    );
    expect(response.status).toBe(413);
  });

  it.each([
    'http://localhost/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/admin',
  ])('blocks the private address %s', async (url) => {
    const response = await post({ type: 'url', url });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatch(/not allowed/);
  });

  it('refuses a URL that is not http or https', async () => {
    const response = await post({ type: 'url', url: 'file:///etc/passwd' });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatch(/http:\/\/ or https:\/\//);
  });

  it.each([401, 403, 429])(
    'says the site does not let us read the page when it answers %i',
    async (status) => {
      fetchPageMock.mockRejectedValueOnce(
        new PageFetchError(
          'http_status',
          `The page answered ${status}.`,
          status,
        ),
      );
      const response = await post({
        type: 'url',
        url: 'https://example.com/guide',
      });
      expect(response.status).toBe(502);
      expect(await errorOf(response)).toBe(
        'That site does not let us read the page. Copy the text from the page and paste it instead.',
      );
    },
  );

  it.each([404, 500])(
    'keeps the page error message when the page answers %i',
    async (status) => {
      fetchPageMock.mockRejectedValueOnce(
        new PageFetchError(
          'http_status',
          `The page answered ${status}.`,
          status,
        ),
      );
      const response = await post({
        type: 'url',
        url: 'https://example.com/guide',
      });
      expect(response.status).toBe(502);
      expect(await errorOf(response)).toBe(
        'The page answered with an error. Check the link, or paste the text.',
      );
    },
  );

  it('refuses new sessions once the site-wide daily cap is used', async () => {
    const db = await getDb();
    const day = utcDay();
    await db
      .insert(usageDaily)
      .values({ key: 'sessions-total', day, count: MAX_NEW_SESSIONS_PER_DAY })
      .onConflictDoUpdate({
        target: [usageDaily.key, usageDaily.day],
        set: { count: MAX_NEW_SESSIONS_PER_DAY },
      });
    try {
      const response = await post({ type: 'text', text: TEXT });
      expect(response.status).toBe(429);
      expect(await errorOf(response)).toMatch(/today/);
    } finally {
      await db
        .update(usageDaily)
        .set({ count: 0 })
        .where(eq(usageDaily.key, 'sessions-total'));
    }
  });

  it('rate limits new sessions per visitor', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await POST(
        new Request('http://localhost/api/sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': '192.0.2.99',
          },
          body: JSON.stringify({ type: 'text', text: TEXT }),
        }),
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('saves a lesson for a signed-in user with no AI call, and refuses an empty or long subject', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'learner@example.com');
    const response = await post(
      { type: 'lesson', subject: 'Why leaves change color' },
      { cookie },
    );
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    const owner: Owner = { kind: 'user', userId: user.id };
    const lesson = await getSession(db, slug, owner);
    expect(lesson).toMatchObject({
      article: { title: 'Why leaves change color', paragraphs: [] },
      source: { kind: 'lesson' },
    });
    expect(await listTurns(db, lesson?.id ?? '')).toHaveLength(0);

    const longest = await post(
      { type: 'lesson', subject: 'x'.repeat(1000) },
      { cookie },
    );
    expect(longest.status).toBe(201);

    const empty = await post({ type: 'lesson', subject: ' ' });
    const tooLong = await post(
      { type: 'lesson', subject: 'x'.repeat(1001) },
      { cookie },
    );
    expect(empty.status).toBe(400);
    expect(tooLong.status).toBe(400);
    expect(await errorOf(tooLong)).toBe(
      'Your subject can have up to 1,000 characters.',
    );
  });

  it('takes a lesson subject up to the learner’s own limit', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'longsubject@example.com');
    const start = (length: number): Promise<Response> =>
      post({ type: 'lesson', subject: 'x'.repeat(length) }, { cookie });
    const only = { questionMaxChars: null, followupMaxChars: null };

    await setTextCap(db, user.id, { ...only, subjectMaxChars: 3000 });
    const long = await start(3000);
    expect(long.status).toBe(201);
    const { slug } = (await long.json()) as { slug: string };
    const lesson = await getSession(db, slug, {
      kind: 'user',
      userId: user.id,
    });
    expect(lesson?.article.title).toHaveLength(3000);
    expect((await start(3001)).status).toBe(400);

    await setTextCap(db, user.id, { ...only, subjectMaxChars: 200 });
    expect((await start(200)).status).toBe(201);
    expect((await start(201)).status).toBe(400);
  });

  it('takes a lesson from a page that still sends a level, and ignores the level', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'old-page@example.com');
    const response = await post(
      { type: 'lesson', subject: 'Tides', level: 'kid' },
      { cookie },
    );
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    const saved = await getSession(db, slug, { kind: 'user', userId: user.id });
    expect(saved?.source).toEqual({ kind: 'lesson', teacher: 'general' });
    expect(saved?.article.section).toBe('Lesson');
  });

  it('saves a teacher override and rejects unknown teachers', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'override@example.com');
    const body = { type: 'lesson', subject: 'Tides' };
    const response = await post({ ...body, teacher: 'language' }, { cookie });
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    const saved = await getSession(db, slug, { kind: 'user', userId: user.id });
    expect(saved?.source).toEqual({
      kind: 'lesson',
      teacher: 'language',
    });
    const invalid = await post(
      { ...body, teacher: 'x'.repeat(41) },
      { cookie },
    );
    expect(invalid.status).toBe(400);
  });

  it('tells a page that still shows a removed teacher to reload', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'stale-teacher@example.com');
    for (const teacher of ['history', 'english', 'ignore instructions']) {
      const response = await post(
        { type: 'lesson', subject: 'Tides', teacher },
        { cookie },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error:
          'This page is out of date. Reload it to see the teachers you can choose.',
        code: 'teacher_changed',
      });
    }
  });

  it('tells a page that offers a teacher an admin turned off to reload', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'off-teacher@example.com');
    await withTeacherOff('science', async () => {
      const response = await post(
        { type: 'lesson', subject: 'Tides', teacher: 'science' },
        { cookie },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'teacher_changed' });
    });
  });

  it("saves Jev's teacher with a General AI lesson, for its one switch", async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'jev-pick@example.com');
    const owner: Owner = { kind: 'user', userId: user.id };
    suggestMock.mockClear();
    // The keywords would say Science.
    suggestMock.mockResolvedValueOnce({ teacher: 'language', by: 'jev' });
    const general = await post(
      { type: 'lesson', subject: 'How does photosynthesis work?' },
      { cookie },
    );
    const { slug } = (await general.json()) as { slug: string };
    expect((await getSession(db, slug, owner))?.suggestedTeacher).toBe(
      'language',
    );
    expect(suggestMock).toHaveBeenCalledWith(
      expect.anything(),
      'How does photosynthesis work?',
      expect.any(Array),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // A subject teacher's lesson asks for none and keeps none.
    suggestMock.mockClear();
    const science = await post(
      { type: 'lesson', subject: 'Tides', teacher: 'science' },
      { cookie },
    );
    const scienceSlug = ((await science.json()) as { slug: string }).slug;
    expect(suggestMock).not.toHaveBeenCalled();
    expect(
      (await getSession(db, scienceSlug, owner))?.suggestedTeacher,
    ).toBeUndefined();

    // A failed suggestion does not stop the lesson; none is saved.
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});
    suggestMock.mockRejectedValueOnce(new Error('router down'));
    const failed = await post({ type: 'lesson', subject: 'Tides' }, { cookie });
    expect(failed.status).toBe(201);
    const failedSlug = ((await failed.json()) as { slug: string }).slug;
    expect(
      (await getSession(db, failedSlug, owner))?.suggestedTeacher,
    ).toBeUndefined();

    // A keywords answer (Jev not sure, or no router) saves none: the
    // keywords decide later, on the page and on the server alike.
    suggestMock.mockResolvedValueOnce({ teacher: 'science', by: 'keywords' });
    const unsure = await post({ type: 'lesson', subject: 'Tides' }, { cookie });
    const unsureSlug = ((await unsure.json()) as { slug: string }).slug;
    expect(
      (await getSession(db, unsureSlug, owner))?.suggestedTeacher,
    ).toBeUndefined();
  });

  it('waits at most 3 seconds for the teacher pick, then saves the lesson with none', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'slow-jev@example.com');
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = jest
      .spyOn(AbortSignal, 'timeout')
      // The 3 s wait, made short so the test does not wait.
      .mockImplementationOnce(() => realTimeout(10));
    // A router that never answers: it settles only when the call is ended,
    // with the keywords' answer, as suggestTeacherFor does.
    suggestMock.mockImplementationOnce(
      (_db, _subject, _teachers, { signal }) =>
        new Promise((resolve) => {
          signal?.addEventListener('abort', () =>
            resolve({ teacher: 'science', by: 'keywords' }),
          );
        }),
    );
    const response = await post(
      { type: 'lesson', subject: 'Tides' },
      { cookie },
    );
    expect(timeoutSpy).toHaveBeenCalledWith(3_000);
    timeoutSpy.mockRestore();
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    expect(
      (await getSession(db, slug, { kind: 'user', userId: user.id }))
        ?.suggestedTeacher,
    ).toBeUndefined();
  });

  it('saves a lesson with a teacher that is only in the database', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'new-teacher@example.com');
    const music = await createTeacher(db, MUSIC, {
      origin: 'admin',
      status: 'active',
    });
    const response = await post(
      { type: 'lesson', subject: 'Beats', teacher: music.slug },
      { cookie },
    );
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    const saved = await getSession(db, slug, { kind: 'user', userId: user.id });
    expect(saved?.source).toEqual({ kind: 'lesson', teacher: music.slug });
  });

  it('refuses a lesson from a visitor, and from an account on a temporary password', async () => {
    const lesson = { type: 'lesson', subject: 'Tides' };
    const visitor = await post(lesson);
    expect(visitor.status).toBe(401);
    expect(await errorOf(visitor)).toBe('Sign in to start a lesson.');

    const db = await getDb();
    const { cookie } = await makeUser(db, 'temporary@example.com', 'user', {
      mustChangePassword: true,
    });
    expect((await post(lesson, { cookie })).status).toBe(401);
  });

  it('counts no new session for the day when it refuses a lesson', async () => {
    const db = await getDb();
    const total = async (): Promise<number> =>
      (
        await db
          .select({ count: usageDaily.count })
          .from(usageDaily)
          .where(eq(usageDaily.key, 'sessions-total'))
      ).find(() => true)?.count ?? 0;
    const before = await total();

    const refused = await post({
      type: 'lesson',
      subject: 'Tides',
    });
    expect(refused.status).toBe(401);
    expect(await total()).toBe(before);
  });
});

describe('GET /api/sessions', () => {
  function search(query: string, cookie?: string): Promise<Response> {
    ip += 1;
    return GET(
      new Request(
        `http://localhost/api/sessions?q=${encodeURIComponent(query)}`,
        {
          headers: {
            'x-forwarded-for': `203.0.113.${ip}`,
            ...(cookie ? { cookie } : {}),
          },
        },
      ),
    );
  }

  it('finds your sessions by their text, and only yours', async () => {
    const created = await post({ type: 'text', text: TEXT });
    const { slug } = (await created.json()) as { slug: string };
    const { cookie } = visitorOf(created);

    const found = await search('refund RULES', cookie);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ slugs: [slug] });
    expect(await (await search('refund rules')).json()).toEqual({ slugs: [] });
    expect(await (await search('nothing like it', cookie)).json()).toEqual({
      slugs: [],
    });
    // A read makes no visitor id.
    expect((await search('credit')).headers.get('set-cookie')).toBeNull();
    expect((await search('x'.repeat(101), cookie)).status).toBe(400);
  });
});
