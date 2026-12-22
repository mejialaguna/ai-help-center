'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import { isCurrent, navItemsFor } from '@/components/site-header/nav-items';
import { useUsage } from '@/components/use-usage';

import { initials } from './initials';

async function signOut(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
  // A full page load on purpose: it drops every signed-in state the client
  // holds (header, usage counter, open dialogs), which a router push keeps.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/');
}

const NAV_ICONS: Record<string, IconName> = {
  '/': 'home',
  '/ask': 'web',
  '/learn': 'lesson',
  '/demo': 'text',
  '/sessions': 'question',
  '/dashboard': 'dashboard',
};

const ITEM =
  'flex w-full cursor-pointer items-center gap-[9px] rounded-[7px] px-[13px] py-[11px] text-left text-[0.9375rem] font-medium hover:bg-paper hover:text-rose-ink';

/**
 * Only on a small screen, where the header hides the main links. MainNav
 * hides at max-[1000px] (below 1000px); this is its exact pair.
 */
const SMALL_ONLY = 'min-[1000px]:hidden';

/**
 * The account links in the header. A client component, so the pages stay
 * static: the server does not read cookies to render them.
 *
 * A signed-in user gets a menu, "Account", with Saved sessions,
 * Settings and Sign out. It is a disclosure (a button that shows a list of links), so it
 * works with the keyboard and screen readers without menu-role key handling.
 * On a small screen the menu also holds the main links; a visitor gets a
 * "Menu" button there for them.
 */
export function AccountNav(): ReactNode {
  const { user } = useUsage();
  const pathname = usePathname();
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
        container.current?.querySelector('button')?.focus();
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

  const signedIn = user !== null && !user.mustChangePassword;
  const isAdmin = user?.role === 'admin';
  const label = signedIn ? 'Account' : 'Menu';

  const navLinks = [
    ...(pathname === '/' ? [] : [{ href: '/', label: 'Home' }]),
    ...navItemsFor(user).filter(({ href }) => href !== '/admin/requests'),
  ].map(({ href, label: text }) => (
    <li key={href} className={SMALL_ONLY}>
      <Link
        href={href}
        aria-current={isCurrent(pathname, href) ? 'page' : undefined}
        onClick={() => setOpen(false)}
        className={`${ITEM} aria-[current=page]:font-semibold aria-[current=page]:text-rose-ink`}
      >
        <Icon name={NAV_ICONS[href] ?? 'home'} size={17} />
        {text}
      </Link>
    </li>
  ));

  const menu = (
    <div ref={container} className={`relative ${signedIn ? '' : SMALL_ONLY}`}>
      <button
        type='button'
        aria-expanded={open}
        aria-controls='account-menu'
        onClick={() => setOpen((value) => !value)}
        className={`flex cursor-pointer items-center gap-[9px] text-[0.9375rem] font-[550] hover:text-rose-ink ${
          // The visitor's Menu button is only an icon: a 40px target.
          signedIn ? '' : 'min-h-10 min-w-10 justify-center'
        }`}
      >
        {signedIn ? (
          <span
            aria-hidden='true'
            className='grid h-[35px] w-[35px] place-items-center rounded-full bg-[#ffe1ed] text-[0.8125rem] font-bold text-[#8e1049]'
          >
            {initials(user.username, isAdmin)}
          </span>
        ) : (
          <Icon name='menu' />
        )}
        <span className={signedIn ? 'max-[640px]:sr-only' : 'sr-only'}>
          {label}
        </span>
        {signedIn && <Icon name='down' size={16} />}
      </button>
      {open && (
        <ul
          id='account-menu'
          className='absolute top-full right-0 z-30 mt-3 min-w-[252px] max-h-[75dvh] overflow-y-auto rounded-xl border border-line bg-white p-1.5 text-night shadow-[0_8px_24px_#16141d15,0_2px_5px_#16141d09]'
        >
          {navLinks}
          {user?.mustChangePassword && (
            <li className='min-[480px]:hidden'>
              <button
                type='button'
                className={ITEM}
                onClick={() => void signOut()}
              >
                <Icon name='signOut' size={17} />
                Sign out
              </button>
            </li>
          )}
          {signedIn && (
            <>
              <li
                aria-hidden='true'
                className={`${SMALL_ONLY} mx-2 my-1 border-t border-line`}
              />
              <li>
                <Link
                  href='/sessions?saved=1'
                  onClick={() => setOpen(false)}
                  className={ITEM}
                >
                  <Icon name='bookmark' size={17} />
                  Saved sessions
                </Link>
              </li>
              {isAdmin && (
                <li>
                  <Link
                    href='/admin/requests'
                    onClick={() => setOpen(false)}
                    className={ITEM}
                  >
                    <Icon name='addUser' size={17} />
                    Admin · Account requests
                  </Link>
                </li>
              )}
              <li>
                <Link
                  href='/account'
                  onClick={() => setOpen(false)}
                  className={ITEM}
                >
                  <Icon name='settings' size={17} />
                  Settings
                </Link>
              </li>
              <li>
                <button
                  type='button'
                  onClick={() => void signOut()}
                  className={ITEM}
                >
                  <Icon name='signOut' size={17} />
                  Sign out
                </button>
              </li>
            </>
          )}
        </ul>
      )}
    </div>
  );

  if (!user) {
    return (
      <div className='flex items-center gap-5 whitespace-nowrap max-[480px]:gap-1'>
        <Link
          href='/login'
          className='flex items-center gap-2 text-[0.9375rem] font-semibold text-night hover:text-rose-ink max-[540px]:text-sm'
        >
          <Icon name='signIn' size={18} className='max-[640px]:hidden' />
          Sign in
        </Link>
        {menu}
      </div>
    );
  }

  if (user.mustChangePassword) {
    return (
      <div className='flex items-center gap-3 text-sm font-semibold max-[480px]:text-[0.8125rem] max-[480px]:gap-1'>
        <Link
          href='/account/password'
          className='text-rose-ink underline underline-offset-4 max-[480px]:max-w-20 max-[380px]:text-xs'
        >
          <span className='max-[480px]:sr-only'>Choose your </span>password
        </Link>
        <button
          type='button'
          onClick={() => void signOut()}
          className='cursor-pointer hover:text-rose-ink max-[480px]:hidden'
        >
          Sign out
        </button>
        {menu}
      </div>
    );
  }

  return menu;
}
