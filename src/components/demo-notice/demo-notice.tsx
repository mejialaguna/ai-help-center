'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** How long the banner stays on screen on each page. */
export const DEMO_NOTICE_MS = 5000;

/**
 * The demo banner: says the demo content is invented, then hides itself.
 * It shows again for the same time on every page the reader opens, also on
 * one they saw before, so a reader who opens an article late still sees it.
 */
export function DemoNotice(): ReactNode {
  // The demo layout stays mounted between pages. A new key on each page
  // starts the banner fresh there.
  return <TimedBanner key={usePathname()} />;
}

function TimedBanner(): ReactNode {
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
    <div className='note mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-label text-[1.0625rem]'>
      <Link href='/demo' className='link font-bold'>
        Fernhill Help Center
      </Link>
      <p>
        Demo. Fernhill is a made-up product. Its articles, rules and numbers are
        made up for testing.
      </p>
    </div>
  );
}
