/** @jest-environment node */
import type { User } from '@/lib/auth';
import { currentUser } from '@/lib/current-user';

import AccountSettingsPage from './page';
import ChoosePasswordPage from './password/page';

jest.mock('@/lib/current-user', () => ({ currentUser: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const mockedUser = jest.mocked(currentUser);

function user(mustChangePassword: boolean): User {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'ana@example.com',
    username: 'ana',
    role: 'user',
    mustChangePassword,
    dailyBudgetMicroUsd: null,
    uploadCapped: true,
    uploadMaxBytes: null,
    uploadMaxChars: null,
    questionMaxChars: null,
    subjectMaxChars: null,
    followupMaxChars: null,
  };
}

describe('account pages', () => {
  it('sends a visitor to sign in', async () => {
    mockedUser.mockResolvedValue(null);
    await expect(ChoosePasswordPage()).rejects.toThrow('redirect:/login');
    await expect(AccountSettingsPage()).rejects.toThrow('redirect:/login');
  });

  it('opens the first-password page only on a temporary password', async () => {
    mockedUser.mockResolvedValue(user(false));
    await expect(ChoosePasswordPage()).rejects.toThrow('redirect:/account');

    mockedUser.mockResolvedValue(user(true));
    await expect(ChoosePasswordPage()).resolves.toBeTruthy();
  });

  it('sends a temporary password from Settings to the first-password page', async () => {
    mockedUser.mockResolvedValue(user(true));
    await expect(AccountSettingsPage()).rejects.toThrow(
      'redirect:/account/password',
    );

    mockedUser.mockResolvedValue(user(false));
    await expect(AccountSettingsPage()).resolves.toBeTruthy();
  });
});
