import type { ReactNode } from 'react';

import Link from 'next/link';

export default function SessionNotFound(): ReactNode {
  return (
    <main className='pt-14 pb-4'>
      <h1 className='page-title max-w-[18ch]'>We cannot find this session</h1>
      <p className='mt-5 max-w-xl text-xl leading-relaxed'>
        A session opens only in the browser or account that made it. It may also
        have expired (after 24 hours for visitors, 30 days when signed in) or
        been deleted.
      </p>
      <div className='mt-7 flex flex-wrap gap-x-8 gap-y-2 font-label text-[1.0625rem] font-semibold'>
        <Link href='/sessions' className='link'>
          My sessions
        </Link>
        <Link href='/' className='link'>
          Start a new session
        </Link>
      </div>
    </main>
  );
}
