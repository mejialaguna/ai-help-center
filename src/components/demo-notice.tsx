'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** How long the banner stays on screen on each page. */
export const DEMO_NOTICE_MS = 5000;

/**
 * The demo banner: says the demo content is invented, then hides itself.
 * It shows again for the same time on each new page, so a reader who opens
 * an article late still sees it there.
 */
export function DemoNotice(): ReactNode {
  const pathname = usePathname();
  // The page the banner timed out on. A new page shows it again.
  const [hiddenOn, setHiddenOn] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setHiddenOn(pathname);
    }, DEMO_NOTICE_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [pathname]);

  if (hiddenOn === pathname) {
    return null;
  }
  return (
    <div className='border-b border-amber-200 bg-amber-50'>
      <div className='mx-auto flex max-w-5xl flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3'>
        <Link href='/demo' className='font-serif text-lg font-bold'>
          Fernhill Help Center
        </Link>
        <p className='text-sm text-stone-700'>
          Demo. Fernhill is a made-up product. Its articles, rules and numbers
          are made up for testing.
        </p>
      </div>
    </div>
  );
}
