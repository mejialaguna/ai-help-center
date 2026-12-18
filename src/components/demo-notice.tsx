'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

/** How long the banner stays on screen. */
export const DEMO_NOTICE_MS = 5000;

/**
 * The demo banner: says the demo content is invented, then hides itself. It
 * shows once each time a reader enters the demo: the demo layout keeps it
 * mounted while the reader moves between articles.
 */
export function DemoNotice(): ReactNode {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(false);
    }, DEMO_NOTICE_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, []);

  if (!visible) {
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
