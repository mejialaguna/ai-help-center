import type { ReactNode } from 'react';

import { LoginForm } from '@/components/login-form';

import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  link: 'That sign-in link does not work. It may be used or expired. Ask for a new one below.',
  unavailable: 'Sign-in is not available right now. Try again soon.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}): Promise<ReactNode> {
  const { error } = await searchParams;
  const message = typeof error === 'string' ? ERRORS[error] : undefined;
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>Sign in</h1>
      <p className='mt-3 max-w-xl text-stone-700'>
        There are no passwords. Enter your email and we send you a link that
        signs you in. Accounts are by approval: if you do not have one, use the
        site until you reach the free limit, then ask for one.
      </p>
      {message && (
        <p
          role='alert'
          className='mt-4 max-w-md rounded border border-red-400 p-2 text-sm'
        >
          {message}
        </p>
      )}
      <LoginForm />
    </main>
  );
}
