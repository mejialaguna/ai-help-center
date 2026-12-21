/** @jest-environment node */
import type { ReactElement } from 'react';

import { currentUser, requireUser } from '@/lib/current-user';
import type * as DbClient from '@/lib/db/client';
import { createLesson } from '@/lib/sources/sessions';
import { makeUser } from '@/test/server';

import LessonPage from './page';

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
});
