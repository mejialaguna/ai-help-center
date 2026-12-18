import './globals.css';

import type { ReactNode } from 'react';

import Link from 'next/link';

import { AccountNav } from '@/components/account-nav';
import { HomeLink } from '@/components/home-link';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Help Center — AI in a product and in the development loop',
  description:
    'A portfolio project: a demo help center with AI summaries and cited answers, built with Claude in the development loop.',
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <html lang='en'>
      <body className='min-h-screen bg-stone-50 text-stone-900 antialiased'>
        <header className='border-b border-stone-300 bg-white'>
          <div className='mx-auto flex max-w-5xl items-baseline justify-between px-4 py-4'>
            <Link href='/' className='font-serif text-2xl font-bold'>
              AI Help Center
            </Link>
            <nav aria-label='Main' className='flex gap-5 text-sm'>
              <HomeLink />
              <Link href='/demo' className='hover:underline'>
                Demo
              </Link>
              <Link href='/sessions' className='hover:underline'>
                My sessions
              </Link>
              <Link href='/dashboard' className='hover:underline'>
                AI dashboard
              </Link>
              <AccountNav />
            </nav>
          </div>
        </header>
        {children}
        <footer className='mx-auto max-w-5xl px-4 py-8 text-sm text-stone-600'>
          Portfolio project. Fernhill is not a real product, and every rule and
          number in the demo is made up.
        </footer>
      </body>
    </html>
  );
}
