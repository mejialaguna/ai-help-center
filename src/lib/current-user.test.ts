/** @jest-environment node */
import { findUserBySession } from '@/lib/auth';
import type { User } from '@/lib/auth';

import { requireUser } from './current-user';

const mockCookie = jest.fn<{ value: string } | undefined, []>();
jest.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => mockCookie() }),
}));
jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
jest.mock('@/lib/db/client', () => ({ getDb: () => Promise.resolve({}) }));
jest.mock('@/lib/auth', () => ({ findUserBySession: jest.fn() }));

const mockedFind = jest.mocked(findUserBySession);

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

describe('requireUser', () => {
  it('sends a visitor to sign in, and back to the page after', async () => {
    mockCookie.mockReturnValue(undefined);
    await expect(requireUser('/learn')).rejects.toThrow(
      'redirect:/login?next=%2Flearn',
    );
  });

  it('sends an account on a temporary password to choose its own', async () => {
    mockCookie.mockReturnValue({ value: 'a'.repeat(43) });
    mockedFind.mockResolvedValue(user(true));
    await expect(requireUser('/learn')).rejects.toThrow(
      'redirect:/account/password',
    );
  });

  it('gives back a signed-in user', async () => {
    mockCookie.mockReturnValue({ value: 'a'.repeat(43) });
    mockedFind.mockResolvedValue(user(false));
    await expect(requireUser('/learn')).resolves.toMatchObject({
      username: 'ana',
    });
  });
});
