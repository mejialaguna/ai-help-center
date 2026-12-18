import './globals.css';

import type { ReactNode } from 'react';

import { Barlow_Semi_Condensed, Spectral } from 'next/font/google';
import Link from 'next/link';

import { AccountNav } from '@/components/account-nav';
import { HomeLink } from '@/components/home-link';
import { env } from '@/env';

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

/** The printer's color bar at the top of a proof: process inks, then greys. */
const COLOR_BAR = [
  '#009fe3',
  '#e6007e',
  '#ffed00',
  '#000000',
  '#404040',
  '#808080',
  '#bfbfbf',
];

/** Corner crop marks around the sheet. They only show on wider screens. */
const CROP_MARKS = [
  'left-[-20px] top-0 w-3.5 border-t',
  'left-0 top-[-20px] h-3.5 border-l',
  'right-[-20px] top-0 w-3.5 border-t',
  'right-0 top-[-20px] h-3.5 border-l',
  'left-[-20px] bottom-0 w-3.5 border-t',
  'left-0 bottom-[-20px] h-3.5 border-l',
  'right-[-20px] bottom-0 w-3.5 border-t',
  'right-0 bottom-[-20px] h-3.5 border-l',
];

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  const proof = env.VERCEL_GIT_COMMIT_SHA
    ? `Proof ${env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)}`
    : 'Proof: local build';
  return (
    <html lang='en' className={`${spectral.variable} ${barlow.variable}`}>
      <body className='min-h-screen bg-bench font-serif text-lg text-ink antialiased'>
        <div className='px-3 pt-5 pb-12 sm:px-8'>
          <div className='mx-auto mb-2.5 flex max-w-[76rem] flex-wrap items-center justify-between gap-2 font-label text-sm font-semibold'>
            <div aria-hidden='true' className='flex'>
              {COLOR_BAR.map((color) => (
                <span
                  key={color}
                  className='h-3.5 w-5'
                  style={{ background: color }}
                />
              ))}
            </div>
            <span>{proof}</span>
          </div>
          <div className='relative mx-auto max-w-[76rem] bg-sheet px-5 pt-8 pb-16 sm:px-10 lg:px-14'>
            {CROP_MARKS.map((mark) => (
              <span
                key={mark}
                aria-hidden='true'
                className={`absolute hidden border-ink sm:block ${mark}`}
              />
            ))}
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
        </div>
      </body>
    </html>
  );
}
