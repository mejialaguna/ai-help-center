'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

import { useUsage } from '@/components/use-usage';

async function signOut(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
  // A full page load on purpose: it drops every signed-in state the client
  // holds (header, usage counter, open dialogs), which a router push keeps.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/');
}

/**
 * The account links in the header. A client component, so the pages stay
 * static: the server does not read cookies to render them.
 *
 * A signed-in user gets a menu, "Admin" or "Account", with Settings and
 * Sign out. It is a disclosure (a button that shows a list of links), so it
 * works with the keyboard and screen readers without menu-role key handling.
 */
export function AccountNav(): ReactNode {
  const { user } = useUsage();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    function onPointerDown(event: PointerEvent): void {
      if (!container.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) {
    return (
      <Link href='/login' className='link'>
        Sign in
      </Link>
    );
  }

  if (user.mustChangePassword) {
    return (
      <>
        <Link href='/account/password' className='link text-magenta-ink'>
          Choose your password
        </Link>
        <button
          type='button'
          onClick={() => void signOut()}
          className='cursor-pointer hover:text-magenta-ink'
        >
          Sign out
        </button>
      </>
    );
  }

  const isAdmin = user.role === 'admin';
  return (
    <div ref={container} className='relative'>
      <button
        type='button'
        aria-expanded={open}
        aria-controls='account-menu'
        onClick={() => setOpen((value) => !value)}
        className='flex cursor-pointer items-center gap-1 hover:text-magenta-ink'
      >
        {isAdmin ? 'Admin' : 'Account'}
        <span aria-hidden='true' className='text-xs'>
          ▾
        </span>
      </button>
      {open && (
        <ul
          id='account-menu'
          className='absolute right-0 z-10 mt-2 w-44 border-2 border-ink bg-sheet py-1'
        >
          <li>
            <Link
              href={isAdmin ? '/admin/requests' : '/account'}
              onClick={() => setOpen(false)}
              className='block px-4 py-2 hover:bg-magenta-tint'
            >
              Settings
            </Link>
          </li>
          <li>
            <button
              type='button'
              onClick={() => void signOut()}
              className='block w-full cursor-pointer px-4 py-2 text-left hover:bg-magenta-tint'
            >
              Sign out
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
