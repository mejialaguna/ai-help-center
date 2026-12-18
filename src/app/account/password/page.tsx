import type { ReactNode } from 'react';

import { redirect } from 'next/navigation';

import { ChangePasswordForm } from '@/components/change-password-form';
import { currentUser } from '@/lib/current-user';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Choose your password',
  robots: { index: false, follow: false },
};

/**
 * The first-password screen. Only an account on a temporary password (a new
 * account, or one the admin reset) gets here; everyone else changes their
 * password on /account.
 */
export default async function ChoosePasswordPage(): Promise<ReactNode> {
  const user = await currentUser();
  if (!user) {
    redirect('/login');
  }
  if (!user.mustChangePassword) {
    redirect('/account');
  }
  return (
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>Choose your password</h1>
      <p className='mt-4 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
        Signed in as <strong>{user.username}</strong>. Your password from the
        admin was temporary. Choose your own to start using your account.
      </p>
      <ChangePasswordForm required />
    </main>
  );
}
