import type { ReactNode } from 'react';

import { redirect } from 'next/navigation';

import { currentUser } from '@/lib/current-user';

import { SettingsView } from './settings-view';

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
    <SettingsView username={user.username} isAdmin={user.role === 'admin'} />
  );
}
