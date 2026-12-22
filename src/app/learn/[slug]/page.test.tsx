/** @jest-environment node */
import type { ReactElement, ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { currentUser, requireUser } from '@/lib/current-user';
import type * as DbClient from '@/lib/db/client';
import { extractFromText } from '@/lib/sources/extract';
import { createLesson, saveSessionFile } from '@/lib/sources/sessions';
import { makeUser } from '@/test/server';

import LessonPage, { generateMetadata } from './page';

// requireUser has its own tests. Here it throws as its redirect does, and
// nothing after it may run: no database read, no lesson.
jest.mock('@/lib/current-user', () => ({
  requireUser: jest.fn(),
  currentUser: jest.fn(),
}));
const mockGetDb = jest.fn();
jest.mock('@/lib/db/client', () => ({ getDb: () => mockGetDb() }));

describe('Lesson page', () => {
  it('sends a visitor to sign in, back to this lesson, before any lookup', async () => {
    jest
      .mocked(requireUser)
      .mockRejectedValue(new Error('redirect:/login?next=%2Flearn%2Ftides'));
    await expect(
      LessonPage({ params: Promise.resolve({ slug: 'tides' }) }),
    ).rejects.toThrow('redirect:/login?next=%2Flearn%2Ftides');
    expect(requireUser).toHaveBeenCalledWith('/learn/tides');
    expect(mockGetDb).not.toHaveBeenCalled();
  });

  it('passes the teacher saved with the lesson to the reader, for its one switch', async () => {
    const { getDb } = jest.requireActual<typeof DbClient>('@/lib/db/client');
    const db = await getDb();
    mockGetDb.mockImplementation(getDb);
    const { user } = await makeUser(db, 'page-pick@example.com');
    jest.mocked(requireUser).mockResolvedValue(user);
    jest.mocked(currentUser).mockResolvedValue(user);
    const owner = { kind: 'user', userId: user.id } as const;
    // The keywords would say Science for this subject.
    const saved = await createLesson(db, owner, 'Tides', {
      suggestedTeacher: 'language',
    });
    const old = await createLesson(db, owner, 'Tides');

    const page = (await LessonPage({
      params: Promise.resolve({ slug: saved.article.slug }),
    })) as ReactElement<{ suggestedTeacher?: string }>;
    expect(page.props.suggestedTeacher).toBe('language');

    // None saved (an older lesson): the reader asks the keywords.
    const oldPage = (await LessonPage({
      params: Promise.resolve({ slug: old.article.slug }),
    })) as ReactElement<{ suggestedTeacher?: string }>;
    expect(oldPage.props).not.toHaveProperty('suggestedTeacher');
  });

  it('puts only the start of a very long subject in the tab title', async () => {
    const { getDb } = jest.requireActual<typeof DbClient>('@/lib/db/client');
    const db = await getDb();
    mockGetDb.mockImplementation(getDb);
    const { user } = await makeUser(db, 'page-title@example.com');
    jest.mocked(currentUser).mockResolvedValue(user);
    const lesson = await createLesson(
      db,
      { kind: 'user', userId: user.id },
      'x'.repeat(5000),
    );
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: lesson.article.slug }),
    });
    expect(metadata.title).toBe(`${'x'.repeat(200)}…`);
  });

  it('shows the file the lesson was made from, with a link that opens it', async () => {
    const { getDb } = jest.requireActual<typeof DbClient>('@/lib/db/client');
    const db = await getDb();
    mockGetDb.mockImplementation(getDb);
    const { user } = await makeUser(db, 'page-file@example.com');
    jest.mocked(requireUser).mockResolvedValue(user);
    jest.mocked(currentUser).mockResolvedValue(user);
    const owner = { kind: 'user', userId: user.id } as const;
    const lesson = await createLesson(db, owner, 'Homework');
    await saveSessionFile(db, lesson.id, {
      name: 'Homework.pdf',
      type: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 made-up'),
    });
    const plain = await createLesson(db, owner, 'Tides');

    const notice = async (slug: string): Promise<string> => {
      const page = (await LessonPage({
        params: Promise.resolve({ slug }),
      })) as ReactElement<{ notice: ReactNode }>;
      return renderToStaticMarkup(page.props.notice);
    };
    const html = await notice(lesson.article.slug);
    expect(html).toContain('Attached file');
    expect(html).toContain('Homework.pdf');
    expect(html).toContain(`href="/api/sessions/${lesson.article.slug}/file"`);
    expect(html).toContain('PDF · 1 KB');
    expect(await notice(plain.article.slug)).not.toContain('Attached file');

    // The reader says where the lesson comes from.
    const fromFile = async (slug: string): Promise<boolean | undefined> =>
      (
        (await LessonPage({
          params: Promise.resolve({ slug }),
        })) as ReactElement<{ fromFile?: boolean }>
      ).props.fromFile;
    expect(await fromFile(lesson.article.slug)).toBe(true);
    expect(await fromFile(plain.article.slug)).toBe(false);
    // The whole file fit: no warning.
    expect(html).not.toContain('Only part of this file is here.');
  });

  it('warns when the lesson uses only the start of a long file', async () => {
    const { getDb } = jest.requireActual<typeof DbClient>('@/lib/db/client');
    const db = await getDb();
    mockGetDb.mockImplementation(getDb);
    const { user } = await makeUser(db, 'page-long-file@example.com');
    jest.mocked(requireUser).mockResolvedValue(user);
    jest.mocked(currentUser).mockResolvedValue(user);
    const owner = { kind: 'user', userId: user.id } as const;
    const paragraph = 'The tide comes in and goes out twice a day. '.repeat(20);
    const lesson = await createLesson(db, owner, 'Long homework', {
      material: extractFromText(Array(60).fill(paragraph).join('\n\n')),
      materialCut: true,
    });
    await saveSessionFile(db, lesson.id, {
      name: 'Long.pdf',
      type: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 made-up'),
    });

    const page = (await LessonPage({
      params: Promise.resolve({ slug: lesson.article.slug }),
    })) as ReactElement<{ notice: ReactNode }>;
    const html = renderToStaticMarkup(page.props.notice);
    expect(html).toContain('Only part of this file is here.');
    expect(html).toContain('The lesson uses only the first');
    expect(html).toContain('The file was too long to read to the end.');
    expect(html).not.toContain('Text you paste');
  });
});
