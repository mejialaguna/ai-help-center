'use client';

import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { HomeLink } from '@/components/home-link';
import { useUsage } from '@/components/use-usage';

import { isCurrent, navItemsFor } from './nav-items';

/**
 * The header links on a wide screen. The current page is marked with
 * aria-current and a magenta bar. On a small screen the same links are in
 * the account menu (AccountNav). Learn shows once the account is known to
 * be signed in, and the AI dashboard once it is known to be an admin.
 */
export function MainNav(): ReactNode {
  const pathname = usePathname();
  const { user } = useUsage();
  return (
    <nav
      aria-label='Main'
      className='ml-auto flex h-full items-center gap-[33px] max-[1100px]:gap-[22px] max-[1040px]:gap-[16px] max-[1000px]:hidden'
    >
      <HomeLink />
      {navItemsFor(user).map(({ href, label }) => {
        const current = isCurrent(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={`relative flex h-full items-center text-[0.9375rem] whitespace-nowrap hover:text-rose-ink ${
              current
                ? 'font-[650] text-night after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:bg-rose'
                : 'font-[550] text-[#44434c]'
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
