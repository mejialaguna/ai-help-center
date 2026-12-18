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
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>Settings</h1>
      <p className='mt-4 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
        Username: <strong>{user.username}</strong>
      </p>

      <h2 className='section-title mt-12 border-t border-ink pt-8'>
        Change password
      </h2>
      <ChangePasswordForm required={false} />

      <h2 className='section-title mt-12 border-t border-ink pt-8'>
        Forgot your password?
      </h2>
      <p className='mt-3 max-w-[40rem] leading-relaxed'>
        Ask the admin for a new temporary password. When the admin approves, you
        are signed out everywhere, and you choose a new password at your next
        sign-in.
      </p>
      <RequestResetButton />
    </main>
  );
}
