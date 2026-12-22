import { render, screen } from '@testing-library/react';

import { requireUser } from '@/lib/current-user';
import type * as BuiltInsModule from '@/lib/ai/built-in-teachers';
import { listMyTeacherRequests } from '@/lib/teachers/request-queries';

import LearnPage from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
// requireUser has its own tests (sign-in redirect, temporary password).
// Here it answers with a signed-in reader, or throws as its redirect does.
jest.mock('@/lib/current-user', () => ({
  requireUser: jest.fn(),
}));
const mockedRequireUser = jest.mocked(requireUser);
type BuiltIns = typeof BuiltInsModule;
// The page reads the teachers and the reader's own teacher requests. The
// teacher store and the request list have their own tests with a database.
jest.mock('@/lib/db/client', () => ({ getDb: jest.fn() }));
jest.mock('@/lib/teachers/store', () => ({
  listActiveCards: jest.fn(
    async () =>
      jest.requireActual<BuiltIns>('@/lib/ai/built-in-teachers')
        .BUILT_IN_TEACHERS,
  ),
}));
jest.mock('@/lib/teachers/request-queries', () => ({
  listMyTeacherRequests: jest.fn(async () => []),
}));

beforeEach(() => {
  mockedRequireUser.mockReset();
  mockedRequireUser.mockResolvedValue({ id: 'u1', role: 'user' } as Awaited<
    ReturnType<typeof requireUser>
  >);
});

describe('Learn page', () => {
  it('asks for a signed-in account, and shows nothing to a visitor', async () => {
    mockedRequireUser.mockRejectedValue(
      new Error('redirect:/login?next=%2Flearn'),
    );
    await expect(LearnPage()).rejects.toThrow('redirect:/login?next=%2Flearn');
    expect(mockedRequireUser).toHaveBeenCalledWith('/learn');
  });

  it('shows the title and the lesson form', async () => {
    render(await LearnPage());
    expect(screen.getByRole('heading', { name: 'Learn' })).toBeInTheDocument();
    expect(
      screen.getByLabelText('What would you like to learn?'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start lesson' }),
    ).toBeInTheDocument();
  });

  it('shows the file size and the subject length this learner has', async () => {
    mockedRequireUser.mockResolvedValue({
      id: 'u1',
      role: 'user',
      uploadCapped: true,
      uploadMaxBytes: 10 * 1024 * 1024,
      uploadMaxChars: null,
      subjectMaxChars: 2500,
    } as Awaited<ReturnType<typeof requireUser>>);
    render(await LearnPage());
    expect(screen.getByText(/PDF up to 10\.0 MB/)).toBeInTheDocument();
    expect(screen.getByText('2,500 characters left')).toBeInTheDocument();
  });

  it('says lessons have no sources to check', async () => {
    render(await LearnPage());
    expect(screen.getByText(/no sources to check/)).toBeInTheDocument();
  });

  it('never names the AI vendor or model', async () => {
    const { container } = render(await LearnPage());
    expect(container.textContent).not.toMatch(
      /claude|haiku|sonnet|opus|anthropic/i,
    );
  });

  it('shows no AI badge in demo mode (AI_PROVIDER=mock in tests)', async () => {
    jest.mocked(listMyTeacherRequests).mockResolvedValueOnce([
      {
        id: 'fits',
        type: 'Fractions',
        status: 'redirected',
        teacherSlug: 'math',
        createdAt: new Date(0),
      },
    ]);
    render(await LearnPage());
    const list = screen.getByRole('region', { name: 'Your teacher requests' });
    expect(list).toHaveTextContent('The Math teacher can already help.');
    // The demo review chose: the page passes demo mode down.
    expect(list).not.toHaveTextContent('AI suggestion');
  });
});
