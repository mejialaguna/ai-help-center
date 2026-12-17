import type { ReactNode } from 'react';

import Link from 'next/link';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: {
    default: 'Fernhill Help Center (demo)',
    template: '%s · Fernhill Help Center (demo)',
  },
  description:
    'A demo help center with AI summaries and cited answers. Fernhill is not a real product.',
};

export default function DemoLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <>
      <div className='border-b border-amber-200 bg-amber-50'>
        <div className='mx-auto flex max-w-5xl flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3'>
          <Link href='/demo' className='font-serif text-lg font-bold'>
            Fernhill Help Center
          </Link>
          <p className='text-sm text-stone-700'>
            Demo. Fernhill is a made-up product, and every rule and number in
            these articles is made up.
          </p>
        </div>
      </div>
      {children}
    </>
  );
}
