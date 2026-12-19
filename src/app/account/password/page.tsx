import type { ReactNode } from 'react';

import { redirect } from 'next/navigation';

import { AuthBox } from '@/components/auth-box';
import { ChangePasswordForm } from '@/components/change-password-form';
import { currentUser } from '@/lib/current-user';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Choose a new password',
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
    <AuthBox
      title='Choose a new password'
      compact
      intro={
        <>
          You’re signed in as <strong>{user.username}</strong> with a temporary
          password. Choose a new one to continue.
        </>
      }
    >
      <ChangePasswordForm required />
    </AuthBox>
  );
}
