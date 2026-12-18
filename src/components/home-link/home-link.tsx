'use client';

import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** A house icon that links home. Hidden on the home page itself. */
export function HomeLink(): ReactNode {
  if (usePathname() === '/') {
    return null;
  }
  return (
    <Link
      href='/'
      aria-label='Home'
      title='Home'
      className='self-center hover:text-magenta-ink'
    >
      <svg
        aria-hidden='true'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth={2}
        strokeLinecap='round'
        strokeLinejoin='round'
        className='h-5 w-5'
      >
        <path d='M3 10.5 12 3l9 7.5' />
        <path d='M5 9.5V21h5v-6h4v6h5V9.5' />
      </svg>
    </Link>
  );
}
