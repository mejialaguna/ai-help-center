/** @jest-environment node */
import { requireUser } from '@/lib/current-user';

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
});
