'use client';

import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { Icon } from '@/components/icons';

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
      className='flex max-[1150px]:hidden h-full items-center text-[#44434c] hover:text-rose-ink'
    >
      <Icon name='home' />
    </Link>
  );
}
