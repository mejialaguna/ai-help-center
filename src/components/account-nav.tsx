'use client';

import type { ReactNode } from 'react';

import Link from 'next/link';

import { useUsage } from './use-usage';

/**
 * The account links in the header. A client component, so the pages stay
 * static: the server does not read cookies to render them.
 */
export function AccountNav(): ReactNode {
  const { user } = useUsage();

  async function signOut(): Promise<void> {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
    window.location.assign('/');
  }

  if (!user) {
    return (
      <Link href='/login' className='hover:underline'>
        Sign in
      </Link>
    );
  }
  return (
    <>
      {user.role === 'admin' && (
        <Link href='/admin/requests' className='hover:underline'>
          Requests
        </Link>
      )}
      <button
        type='button'
        onClick={() => void signOut()}
        className='hover:underline'
      >
        Sign out
      </button>
    </>
  );
}
