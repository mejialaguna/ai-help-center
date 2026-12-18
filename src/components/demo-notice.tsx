'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/** How long the note stays on screen. */
export const DEMO_NOTICE_MS = 5000;

/**
 * Says the demo content is invented, then hides itself. It shows once each
 * time a reader enters the demo: the demo layout keeps it mounted while the
 * reader moves between articles.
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
    <p className='text-sm text-stone-700'>
      Demo. Fernhill is a made-up product. Its articles, rules and numbers are
      made up for testing.
    </p>
  );
}
