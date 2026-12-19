import { render, screen } from '@testing-library/react';

import { requireUser } from '@/lib/current-user';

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

beforeEach(() => {
  mockedRequireUser.mockReset();
  mockedRequireUser.mockResolvedValue({ role: 'user' } as Awaited<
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
});
