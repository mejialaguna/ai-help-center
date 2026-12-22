/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { cleanupIfDue } from '@/lib/cleanup';
import { helpSessions } from '@/lib/db/schema';
import { getDb } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { makeUser } from '@/test/server';

import {
  addTurn,
  claimVisitorSessions,
  createLesson,
  createSession,
  deleteSession,
  dropQuestionsWithoutLesson,
  favoriteSession,
  getSession,
  listSessions,
  listTurns,
  MAX_SESSIONS,
  renameSession,
  searchSessions,
  switchLessonTeacher,
  toPreview,
} from './sessions';

import type { SessionTurn } from './sessions';

const DOCUMENT = {
  title: 'Refund rules',
  paragraphs: ['Refunds take 5 days.', 'Credit notes lower the next bill.'],
  totalChars: 60,
  truncated: false,
};

function visitor(): Owner {
  return { kind: 'visitor', visitorId: randomUUID() };
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe('help sessions', () => {
  it('opens a session only for its owner', async () => {
    const db = await getDb();
    const owner = visitor();
    const session = await createSession(db, owner, DOCUMENT, {
      kind: 'text',
    });

    const slug = session.article.slug;
    expect((await getSession(db, slug, owner))?.article.title).toBe(
      'Refund rules',
    );
    expect(await getSession(db, slug, visitor())).toBeUndefined();
    expect(await getSession(db, slug, null)).toBeUndefined();
    const { user } = await makeUser(db, 'nosy@example.com');
    expect(
      await getSession(db, slug, { kind: 'user', userId: user.id }),
    ).toBeUndefined();
  });

  it("keeps a web page's writer and publish day, and only when found", async () => {
    const db = await getDb();
    const owner = visitor();
    const page = await createSession(
      db,
      owner,
      {
        ...DOCUMENT,
        author: 'Jane Doe',
        published: '2026-12-18',
        audio: 'https://media.example.com/article_a1.m3u8',
      },
      { kind: 'url', url: 'https://news.example.com/committee' },
    );
    expect(
      (await getSession(db, page.article.slug, owner))?.article,
    ).toMatchObject({
      author: 'Jane Doe',
      published: '2026-12-18',
      audio: 'https://media.example.com/article_a1.m3u8',
    });

    const paste = await createSession(db, owner, DOCUMENT, { kind: 'text' });
    const pasted = (await getSession(db, paste.article.slug, owner))?.article;
    expect(pasted).not.toHaveProperty('author');
    expect(pasted).not.toHaveProperty('published');
    expect(pasted).not.toHaveProperty('audio');
  });

  it('keeps a user session 30 days and a visitor session 24 hours', async () => {
    const db = await getDb();
    const now = new Date('2026-12-18T12:00:00Z');
    const { user } = await makeUser(db, 'keeper@example.com');
    const mine = await createSession(
      db,
      { kind: 'user', userId: user.id },
      DOCUMENT,
      { kind: 'text' },
      { now },
    );
    const theirs = await createSession(
      db,
      visitor(),
      DOCUMENT,
      {
        kind: 'url',
        url: 'https://example.com/refunds',
      },
      { now },
    );
    expect(mine.expiresAt.getTime() - now.getTime()).toBe(30 * DAY_MS);
    expect(theirs.expiresAt.getTime() - now.getTime()).toBe(DAY_MS);
    expect(theirs.article.section).toBe('example.com');
  });

  it('does not open or list an expired session, and cleanup deletes it', async () => {
    const db = await getDb();
    const owner = visitor();
    const old = await createSession(
      db,
      owner,
      DOCUMENT,
      { kind: 'text' },
      { now: new Date(Date.now() - 2 * DAY_MS) },
    );
    await addTurn(db, old.id, {
      kind: 'summary',
      question: null,
      answer: 'Old answer.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    expect(await getSession(db, old.article.slug, owner)).toBeUndefined();
    expect(await listSessions(db, owner)).toEqual([]);

    await cleanupIfDue(db);
    // Gone for good, with its questions and answers.
    expect(await listTurns(db, old.id)).toEqual([]);
  });

  it('lists the owner’s sessions newest first, with names and counts', async () => {
    const db = await getDb();
    const owner = visitor();
    const first = await createSession(
      db,
      owner,
      DOCUMENT,
      { kind: 'text' },
      { now: new Date(Date.now() - 60_000) },
    );
    const second = await createSession(
      db,
      owner,
      { ...DOCUMENT, title: 'Invoices' },
      { kind: 'url', url: 'https://example.com/invoices' },
    );
    await addTurn(db, first.id, {
      kind: 'ask',
      question: 'How long?',
      answer: 'Refunds take 5 days.',
      citedParagraphs: [0],
      status: 'ok',
      fallback: false,
    });
    expect(await renameSession(db, first.article.slug, owner, '  Mine  ')).toBe(
      true,
    );

    const list = await listSessions(db, owner);
    expect(list.map((row) => [row.slug, row.name, row.turns])).toEqual([
      [second.article.slug, 'Invoices', 0],
      [first.article.slug, 'Mine', 1],
    ]);
    expect(list[0]?.source).toEqual({
      kind: 'url',
      url: 'https://example.com/invoices',
    });
    expect(await listSessions(db, visitor())).toEqual([]);
  });

  it('lists only the start of a very long lesson subject', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'x'.repeat(500_000));
    expect(lesson.article.title).toHaveLength(500_000);
    expect((await listSessions(db, owner))[0]?.name).toBe('x'.repeat(200));
  });

  it('searches the owner’s names, titles, addresses, questions and answers', async () => {
    const db = await getDb();
    const owner = visitor();
    const text = await createSession(db, owner, DOCUMENT, { kind: 'text' });
    const page = await createSession(
      db,
      owner,
      { ...DOCUMENT, title: 'Invoices' },
      { kind: 'url', url: 'https://example.com/billing' },
    );
    await addTurn(db, text.id, {
      kind: 'ask',
      question: 'How long do credit notes last?',
      answer: 'They last one year.',
      citedParagraphs: [1],
      status: 'ok',
      fallback: false,
    });
    await renameSession(db, page.article.slug, owner, 'Quarterly bills');

    expect(await searchSessions(db, owner, 'refund')).toEqual([
      text.article.slug,
    ]);
    expect(await searchSessions(db, owner, 'ONE YEAR')).toEqual([
      text.article.slug,
    ]);
    expect(await searchSessions(db, owner, 'billing')).toEqual([
      page.article.slug,
    ]);
    expect(await searchSessions(db, owner, 'quarterly')).toEqual([
      page.article.slug,
    ]);
    expect((await searchSessions(db, owner, 'e')).sort()).toEqual(
      [text.article.slug, page.article.slug].sort(),
    );
    // LIKE wildcards are plain text.
    expect(await searchSessions(db, owner, '%')).toEqual([]);
    expect(await searchSessions(db, owner, '_')).toEqual([]);
    expect(await searchSessions(db, owner, '   ')).toEqual([]);
    expect(await searchSessions(db, visitor(), 'refund')).toEqual([]);
    expect(await searchSessions(db, null, 'refund')).toEqual([]);
  });

  it('previews the newest summary or lesson and every question', () => {
    const turn = (
      kind: SessionTurn['kind'],
      answer: string,
      extra: Partial<SessionTurn> = {},
    ): SessionTurn => ({
      id: answer,
      kind,
      question: null,
      answer,
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
      quiz: null,
      createdAt: new Date(),
      ...extra,
    });
    const quiz = {
      questions: [
        {
          type: 'true_false' as const,
          question: 'Is it?',
          choices: ['True', 'False'],
          answer: 0,
          why: 'It is.',
        },
      ],
    };
    expect(
      toPreview([
        turn('lesson', 'First lesson'),
        turn('ask', 'Two.', { question: 'How many?' }),
        turn('lesson', 'Second lesson'),
        turn('ask', 'Here is a quiz.', { question: 'Quiz me', quiz }),
      ]),
    ).toEqual({
      overview: { kind: 'lesson', text: 'Second lesson' },
      questions: [
        { id: 'Two.', question: 'How many?', answer: 'Two.', quizQuestions: 0 },
        {
          id: 'Here is a quiz.',
          question: 'Quiz me',
          answer: 'Here is a quiz.',
          quizQuestions: 1,
        },
      ],
    });
    const long = turn('ask', 'Yes.', { question: 'q'.repeat(500_000) });
    expect(toPreview([long]).questions[0]?.question).toBe(
      `${'q'.repeat(300)}…`,
    );
    expect(toPreview([turn('summary', '')])).toEqual({
      overview: null,
      questions: [],
    });
  });

  it('renames back to the title with a blank name', async () => {
    const db = await getDb();
    const owner = visitor();
    const session = await createSession(db, owner, DOCUMENT, {
      kind: 'text',
    });
    await renameSession(db, session.article.slug, owner, 'Temp');
    await renameSession(db, session.article.slug, owner, '   ');
    expect((await listSessions(db, owner))[0]?.name).toBe('Refund rules');
  });

  it('saves a session to favorites and takes it out, for its owner only', async () => {
    const db = await getDb();
    const owner = visitor();
    const session = await createSession(db, owner, DOCUMENT, {
      kind: 'text',
    });
    const slug = session.article.slug;
    expect(session.favorite).toBe(false);

    expect(await favoriteSession(db, slug, visitor(), true)).toBe(false);
    expect((await getSession(db, slug, owner))?.favorite).toBe(false);

    expect(await favoriteSession(db, slug, owner, true)).toBe(true);
    expect((await getSession(db, slug, owner))?.favorite).toBe(true);
    expect((await listSessions(db, owner))[0]?.favorite).toBe(true);

    expect(await favoriteSession(db, slug, owner, false)).toBe(true);
    expect((await listSessions(db, owner))[0]?.favorite).toBe(false);
  });

  it('drops a favorite with its session, deleted or expired', async () => {
    const db = await getDb();
    const owner = visitor();
    const gone = await createSession(db, owner, DOCUMENT, { kind: 'text' });
    const old = await createSession(db, owner, DOCUMENT, { kind: 'text' });
    await favoriteSession(db, gone.article.slug, owner, true);
    await favoriteSession(db, old.article.slug, owner, true);

    await deleteSession(db, gone.article.slug, owner);
    await db
      .update(helpSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(helpSessions.slug, old.article.slug));

    expect(await listSessions(db, owner)).toEqual([]);
    // Saving either one again finds nothing to change.
    expect(await favoriteSession(db, gone.article.slug, owner, true)).toBe(
      false,
    );
    expect(await favoriteSession(db, old.article.slug, owner, true)).toBe(
      false,
    );
  });

  it('lets only the owner rename or delete', async () => {
    const db = await getDb();
    const owner = visitor();
    const session = await createSession(db, owner, DOCUMENT, {
      kind: 'text',
    });
    const slug = session.article.slug;
    expect(await renameSession(db, slug, visitor(), 'Hijack')).toBe(false);
    expect(await deleteSession(db, slug, visitor())).toBe(false);
    expect(await getSession(db, slug, owner)).toBeDefined();

    expect(await deleteSession(db, slug, owner)).toBe(true);
    expect(await getSession(db, slug, owner)).toBeUndefined();
  });

  it('keeps only the newest sessions of a visitor', async () => {
    const db = await getDb();
    const owner = visitor();
    const start = Date.now() - 60 * 60_000;
    const made = [];
    for (let i = 0; i <= MAX_SESSIONS.visitor; i += 1) {
      made.push(
        await createSession(
          db,
          owner,
          DOCUMENT,
          { kind: 'text' },
          { now: new Date(start + i * 1000) },
        ),
      );
    }
    const list = await listSessions(db, owner);
    expect(list).toHaveLength(MAX_SESSIONS.visitor);
    // The first one made is the one dropped.
    expect(list.map((row) => row.slug)).not.toContain(made[0]?.article.slug);
  });

  it('moves a visitor’s sessions to the user who signs in, kept 30 days', async () => {
    const db = await getDb();
    const owner = visitor();
    if (owner.kind !== 'visitor') {
      throw new Error('visitor expected');
    }
    const now = new Date(Date.now() - 60_000);
    const session = await createSession(
      db,
      owner,
      DOCUMENT,
      { kind: 'text' },
      { now },
    );
    const { user } = await makeUser(db, 'claimer@example.com');
    const userOwner: Owner = { kind: 'user', userId: user.id };

    await claimVisitorSessions(db, owner.visitorId, user.id);

    const claimed = await getSession(db, session.article.slug, userOwner);
    expect(claimed?.expiresAt.getTime()).toBe(now.getTime() + 30 * DAY_MS);
    expect(await getSession(db, session.article.slug, owner)).toBeUndefined();
  });

  it('does not bring back an expired visitor session at sign-in', async () => {
    const db = await getDb();
    const owner = visitor();
    if (owner.kind !== 'visitor') {
      throw new Error('visitor expected');
    }
    const expired = await createSession(
      db,
      owner,
      DOCUMENT,
      { kind: 'text' },
      { now: new Date(Date.now() - 2 * DAY_MS) },
    );
    const { user } = await makeUser(db, 'late-claimer@example.com');
    await claimVisitorSessions(db, owner.visitorId, user.id);
    expect(
      await getSession(db, expired.article.slug, {
        kind: 'user',
        userId: user.id,
      }),
    ).toBeUndefined();
  });

  it('keeps the fallback mark on a saved answer', async () => {
    const db = await getDb();
    const session = await createSession(db, visitor(), DOCUMENT, {
      kind: 'text',
    });
    await addTurn(db, session.id, {
      kind: 'ask',
      question: 'How long?',
      answer: 'Refunds take 5 days.',
      citedParagraphs: [0],
      status: 'ok',
      fallback: true,
    });
    expect(await listTurns(db, session.id)).toEqual([
      expect.objectContaining({ fallback: true }),
    ]);
  });

  it.each([
    [null, 'general'],
    // Kept: the teachers table says whether it exists. The lesson page and
    // the AI route teach an unknown one as General AI.
    ['engineering', 'engineering'],
  ])(
    'reads a missing or unknown teacher (%s) as %s',
    async (teacher, expected) => {
      const db = await getDb();
      const owner = visitor();
      const lesson = await createLesson(db, owner, 'Fractions');
      await db
        .update(helpSessions)
        .set({ teacher: sql`${teacher}` })
        .where(eq(helpSessions.id, lesson.id));
      const saved = await getSession(db, lesson.article.slug, owner);
      expect(saved?.source).toEqual({
        kind: 'lesson',
        teacher: expected,
      });
    },
  );

  it.each([
    ['arithmetic', 'math'],
    ['advanced-math', 'math'],
    ['english', 'writing'],
    ['history', 'general'],
  ])('reads the retired %s teacher as %s', async (stored, teacher) => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Fractions');
    await db
      .update(helpSessions)
      .set({ teacher: sql`${stored}` })
      .where(eq(helpSessions.id, lesson.id));
    const saved = await getSession(db, lesson.article.slug, owner);
    expect(saved?.source).toMatchObject({ teacher });
  });

  it('lets a General AI lesson switch teacher once, before its first follow-up', async () => {
    const db = await getDb();
    const owner = visitor();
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

    expect(await switchLessonTeacher(db, slug, visitor(), 'science')).toBe(
      'not_found',
    );
    expect(await switchLessonTeacher(db, slug, owner, 'science')).toBe(
      'switched',
    );
    // The General AI lesson is gone: the new teacher writes it again.
    expect(await listTurns(db, lesson.id)).toEqual([]);
    expect((await getSession(db, slug, owner))?.source).toMatchObject({
      teacher: 'science',
    });
    // A subject teacher is fixed.
    expect(await switchLessonTeacher(db, slug, owner, 'math')).toBe('locked');
  });

  it('switches only to the teacher saved with the lesson, when one was saved', async () => {
    const db = await getDb();
    const owner = visitor();
    // The keywords would say Science; Jev's saved pick says Language.
    const lesson = await createLesson(db, owner, 'Tides', {
      suggestedTeacher: 'language',
    });
    const none = await createLesson(db, owner, 'Tides', {
      suggestedTeacher: 'general',
    });
    const science = await createLesson(db, owner, 'Tides', {
      teacher: 'science',
      suggestedTeacher: 'language',
    });
    for (const one of [lesson, none]) {
      await addTurn(db, one.id, {
        kind: 'lesson',
        question: null,
        answer: 'The moon pulls the sea.',
        citedParagraphs: [],
        status: 'ok',
        fallback: false,
      });
    }

    expect(
      (await getSession(db, lesson.article.slug, owner))?.suggestedTeacher,
    ).toBe('language');
    // A subject teacher's lesson keeps no suggestion.
    expect(
      (await getSession(db, science.article.slug, owner))?.suggestedTeacher,
    ).toBeUndefined();
    expect(
      await switchLessonTeacher(db, lesson.article.slug, owner, 'science'),
    ).toBe('not_suggested');
    expect(
      await switchLessonTeacher(db, none.article.slug, owner, 'science'),
    ).toBe('not_suggested');
    expect(
      await switchLessonTeacher(db, lesson.article.slug, owner, 'language'),
    ).toBe('switched');
  });

  it('lets an old History lesson switch, as General AI now teaches it', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Tides');
    await db
      .update(helpSessions)
      .set({ teacher: sql`'history'` })
      .where(eq(helpSessions.id, lesson.id));
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    const slug = lesson.article.slug;
    expect(await switchLessonTeacher(db, slug, owner, 'science')).toBe(
      'switched',
    );
    expect((await getSession(db, slug, owner))?.source).toMatchObject({
      teacher: 'science',
    });
  });

  it('keeps the teacher once a General AI lesson has a follow-up', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Tides');
    const turn = {
      citedParagraphs: [],
      status: 'ok' as const,
      fallback: false,
    };
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
    });
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'ask',
      question: 'Why twice a day?',
      answer: 'Two bulges.',
    });
    expect(
      await switchLessonTeacher(db, lesson.article.slug, owner, 'science'),
    ).toBe('locked');
    expect(await listTurns(db, lesson.id)).toHaveLength(2);
  });

  it('switches only to the teacher that fits the subject, and only after the lesson', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Tides');
    const slug = lesson.article.slug;
    // No lesson yet: nothing to switch.
    expect(await switchLessonTeacher(db, slug, owner, 'science')).toBe(
      'locked',
    );
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'The moon pulls the sea.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    // Tides fit Science, not Math.
    expect(await switchLessonTeacher(db, slug, owner, 'math')).toBe(
      'not_suggested',
    );
    expect(await listTurns(db, lesson.id)).toHaveLength(1);

    const dns = await createLesson(db, owner, 'How does DNS work?');
    await addTurn(db, dns.id, {
      kind: 'lesson',
      question: null,
      answer: 'Names to numbers.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    // No teacher fits: General AI stays.
    expect(
      await switchLessonTeacher(db, dns.article.slug, owner, 'science'),
    ).toBe('not_suggested');
  });

  it('drops a General AI answer that is saved after the teacher switched', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Tides');
    const turn = {
      citedParagraphs: [],
      status: 'ok' as const,
      fallback: false,
    };
    await addTurn(
      db,
      lesson.id,
      { ...turn, kind: 'lesson', question: null, answer: 'Moon.' },
      { teacher: 'general' },
    );
    // Tab A's follow-up streams; tab B switches before it is saved.
    expect(
      await switchLessonTeacher(db, lesson.article.slug, owner, 'science'),
    ).toBe('switched');
    expect(
      await addTurn(
        db,
        lesson.id,
        { ...turn, kind: 'ask', question: 'Why?', answer: 'Two bulges.' },
        { teacher: 'general' },
      ),
    ).toBe('dropped');
    expect(await listTurns(db, lesson.id)).toEqual([]);

    // The new teacher's lesson is kept.
    expect(
      await addTurn(
        db,
        lesson.id,
        { ...turn, kind: 'lesson', question: null, answer: 'Science.' },
        { teacher: 'science' },
      ),
    ).toBe('saved');
    expect(await listTurns(db, lesson.id)).toHaveLength(1);
  });

  it('removes questions with no lesson before them, the leftovers of a switch race', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, 'Tides');
    const turn = {
      citedParagraphs: [],
      status: 'ok' as const,
      fallback: false,
    };
    // A General AI follow-up the switch could not see: no lesson before it.
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'ask',
      question: 'Why?',
      answer: 'Two bulges.',
    });
    await dropQuestionsWithoutLesson(db, lesson.id);
    expect(await listTurns(db, lesson.id)).toEqual([]);

    // The new teacher's lesson and a question about it stay.
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'lesson',
      question: null,
      answer: 'Science.',
    });
    await addTurn(db, lesson.id, {
      ...turn,
      kind: 'ask',
      question: 'And the Sun?',
      answer: 'Smaller tides.',
    });
    await dropQuestionsWithoutLesson(db, lesson.id);
    expect(await listTurns(db, lesson.id)).toEqual([
      expect.objectContaining({ kind: 'lesson' }),
      expect.objectContaining({ kind: 'ask', question: 'And the Sun?' }),
    ]);
  });

  it('saves a lesson with its subject and teacher, and lists it with the other sessions', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(db, owner, '  How   rainbows form ');

    // Spaces are collapsed: one line, one lesson for the same words.
    expect(lesson.article).toMatchObject({
      title: 'How rainbows form',
      paragraphs: [],
    });
    // No teacher picked: General AI, which may switch once later.
    expect(lesson.source).toEqual({
      kind: 'lesson',
      teacher: 'general',
    });
    expect(lesson.article.slug).toMatch(/^how-rainbows-form-[0-9a-f]{12}$/);
    expect(await getSession(db, lesson.article.slug, owner)).toMatchObject({
      source: { kind: 'lesson', teacher: 'general' },
    });

    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'Light bends in rain.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    expect(await listSessions(db, owner)).toEqual([
      expect.objectContaining({
        slug: lesson.article.slug,
        name: 'How rainbows form',
        source: { kind: 'lesson', teacher: 'general' },
        turns: 1,
        questions: 0,
      }),
    ]);

    // A rewrite adds a second lesson turn; it is not a question.
    await addTurn(db, lesson.id, {
      kind: 'lesson',
      question: null,
      answer: 'Rain bends light into colors.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    await addTurn(db, lesson.id, {
      kind: 'ask',
      question: 'Why is red on top?',
      answer: 'It bends least.',
      citedParagraphs: [],
      status: 'ok',
      fallback: false,
    });
    expect(await listSessions(db, owner)).toEqual([
      expect.objectContaining({ turns: 3, questions: 1 }),
    ]);
  });
});
