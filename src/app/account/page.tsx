import type { ReactNode } from 'react';

import { redirect } from 'next/navigation';

import { ChangePasswordForm } from '@/components/change-password-form';
import { RequestResetButton } from '@/components/request-reset-button';
import { currentUser } from '@/lib/current-user';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Settings',
  robots: { index: false, follow: false },
};

export default async function AccountSettingsPage(): Promise<ReactNode> {
  const user = await currentUser();
  if (!user) {
    redirect('/login');
  }
  if (user.mustChangePassword) {
    redirect('/account/password');
  }
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>Settings</h1>
      <p className='mt-3 max-w-xl text-stone-700'>
        Username: <strong>{user.username}</strong>
      </p>

      <h2 className='mt-10 font-serif text-2xl font-bold'>Change password</h2>
      <ChangePasswordForm required={false} />

      <h2 className='mt-10 font-serif text-2xl font-bold'>
        Forgot your password?
      </h2>
      <p className='mt-2 max-w-xl text-stone-700'>
        Ask the admin for a new temporary password. When the admin approves, you
        are signed out everywhere, and you choose a new password at your next
        sign-in.
      </p>
      <RequestResetButton />
    </main>
  );
}
