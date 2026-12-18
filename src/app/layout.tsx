import './globals.css';

import type { ReactNode } from 'react';

import { Barlow_Semi_Condensed, Spectral } from 'next/font/google';
import Link from 'next/link';

import { AccountNav } from '@/components/account-nav';
import { HomeLink } from '@/components/home-link';

import type { Metadata } from 'next';

const spectral = Spectral({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  style: ['normal', 'italic'],
  variable: '--font-spectral',
  display: 'swap',
});

const barlow = Barlow_Semi_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-barlow',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'AI Help Center — AI in a product and in the development loop',
  description:
    'A portfolio project: a demo help center with AI summaries and cited answers, built with AI in the development loop.',
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <html lang='en' className={`${spectral.variable} ${barlow.variable}`}>
      <body className='min-h-screen bg-sheet font-serif text-lg text-ink antialiased'>
        <div className='mx-auto max-w-[76rem] px-5 pt-8 pb-16 sm:px-10 lg:px-14'>
          <header className='flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-b-2 border-ink pb-4'>
            <Link href='/' className='text-2xl font-bold'>
              AI Help Center
            </Link>
            <nav
              aria-label='Main'
              className='flex flex-wrap items-baseline gap-x-6 gap-y-1.5 font-label text-[1.0625rem] font-semibold'
            >
              <HomeLink />
              <Link href='/demo' className='hover:text-magenta-ink'>
                Demo
              </Link>
              <Link href='/sessions' className='hover:text-magenta-ink'>
                My sessions
              </Link>
              <Link href='/dashboard' className='hover:text-magenta-ink'>
                AI dashboard
              </Link>
              <AccountNav />
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
