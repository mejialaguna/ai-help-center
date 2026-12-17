import type { ReactNode } from 'react';

import Link from 'next/link';

export default function SessionNotFound(): ReactNode {
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>This session is gone</h1>
      <p className='mt-3 text-stone-700'>
        Sessions last 24 hours, and a server restart clears them. Start a new
        one from the home page.
      </p>
      <Link href='/' className='mt-6 inline-block font-semibold underline'>
        Start a new session
      </Link>
    </main>
  );
}
