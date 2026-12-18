import type { ReactNode } from 'react';

import Link from 'next/link';

export default function SessionNotFound(): ReactNode {
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>
        We cannot find this session
      </h1>
      <p className='mt-3 max-w-xl text-stone-700'>
        A session opens only in the browser or account that made it. It may also
        have expired (after 24 hours for visitors, 30 days when signed in) or
        been deleted.
      </p>
      <div className='mt-6 flex gap-6'>
        <Link href='/sessions' className='font-semibold underline'>
          My sessions
        </Link>
        <Link href='/' className='font-semibold underline'>
          Start a new session
        </Link>
      </div>
    </main>
  );
}
