'use client';

import { useTransition } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

/**
 * Shown in place of a page that failed to load or crashed (for example, the
 * database did not answer). The header stays. It never shows the error
 * itself: the server and the browser log it.
 */
export default function ErrorPage({
  retry,
}: {
  error: unknown;
  /** Asks the server for the page again, then shows it. */
  retry: () => void;
}): ReactNode {
  // True until the page is here, or has failed again.
  const [retrying, startRetrying] = useTransition();
  return (
    <main className='pt-14 pb-4'>
      <h1 className='page-title max-w-[18ch]'>This page did not load</h1>
      {/* An alert: a page that crashes in use changes with no focus move. */}
      <p role='alert' className='mt-5 max-w-xl text-xl leading-relaxed'>
        Something went wrong on our side. Try again in a moment.
      </p>
      <div className='mt-7 flex flex-wrap items-center gap-x-8 gap-y-3 font-label text-[1.0625rem] font-semibold'>
        <button
          type='button'
          // Not `disabled`: that would take keyboard focus off the button.
          aria-disabled={retrying}
          onClick={() => {
            // One try at a time: a second click adds no request.
            if (!retrying) {
              startRetrying(() => {
                retry();
              });
            }
          }}
          className='btn aria-disabled:cursor-default'
        >
          {retrying ? 'Trying…' : 'Try again'}
        </button>
        <Link href='/' className='link'>
          Go to the home page
        </Link>
      </div>
    </main>
  );
}
