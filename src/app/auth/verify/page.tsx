import type { ReactNode } from 'react';

import Link from 'next/link';

import { tokenSchema } from '@/lib/validation';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Finish signing in',
  robots: { index: false, follow: false },
  // The token is in this page's URL. Do not send it to other sites. Not
  // 'no-referrer': under it, browsers send `Origin: null` with the form post,
  // and the sign-in route's Origin check would refuse every sign-in.
  referrer: 'same-origin',
};

/**
 * The page a sign-in link opens. It signs in only when the person presses
 * the button: mail scanners open links, but they do not press buttons.
 */
export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}): Promise<ReactNode> {
  const token = tokenSchema.safeParse((await searchParams).token);
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>Finish signing in</h1>
      {token.success ? (
        <form method='post' action='/api/auth/verify' className='mt-6'>
          <input type='hidden' name='token' value={token.data} />
          <button
            type='submit'
            className='rounded-md bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700'
          >
            Sign in
          </button>
        </form>
      ) : (
        <p className='mt-4 text-stone-700'>
          This link is not complete. Copy the whole link from the email, or{' '}
          <Link href='/login' className='underline'>
            ask for a new one
          </Link>
          .
        </p>
      )}
    </main>
  );
}
