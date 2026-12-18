/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { makeUser } from '@/test/server';

import {
  addTurn,
  claimVisitorSessions,
  createLesson,
  createSession,
  deleteSession,
  getSession,
  listSessions,
  listTurns,
  MAX_SESSIONS,
  renameSession,
} from './sessions';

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

  it('saves a lesson with its subject and level, and lists it with the other sessions', async () => {
    const db = await getDb();
    const owner = visitor();
    const lesson = await createLesson(
      db,
      owner,
      '  How   rainbows form ',
      'kid',
    );

    expect(lesson.article).toMatchObject({
      title: 'How rainbows form',
      paragraphs: [],
    });
    expect(lesson.source).toEqual({ kind: 'lesson', level: 'kid' });
    expect(lesson.article.slug).toMatch(/^how-rainbows-form-[0-9a-f]{12}$/);
    expect(await getSession(db, lesson.article.slug, owner)).toMatchObject({
      source: { kind: 'lesson', level: 'kid' },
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
        source: { kind: 'lesson', level: 'kid' },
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
