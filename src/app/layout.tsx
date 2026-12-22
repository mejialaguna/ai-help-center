import './globals.css';

import type { ReactNode } from 'react';

import { Barlow_Semi_Condensed, Spectral } from 'next/font/google';
import Link from 'next/link';

import { AccountNav } from '@/components/account-nav';
import { MainNav } from '@/components/site-header';
import { ThemePicker } from '@/components/site-header/theme-picker';

import type { Metadata } from 'next';

// Apply the saved palette before first paint, including on static pages.
const themeScript = `(() => {
  let theme;
  try { theme = localStorage.getItem('help-theme'); } catch {}
  if (theme !== 'light' && theme !== 'dark') {
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
})();`;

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
  title: 'AI Help Center — Ask a page. See the source.',
  description:
    'Ask questions about a page or pasted text and check each answer against the numbered source paragraphs.',
};

/** A speech bubble with a spark: the site's mark. */
function Logo(): ReactNode {
  return (
    <svg
      viewBox='0 0 40 40'
      aria-hidden='true'
      className='h-10 w-10 flex-none max-[820px]:h-[34px] max-[820px]:w-[34px]'
    >
      <path
        fill='currentColor'
        d='M17 4C7 4 1 10 1 19c0 5 2 9 7 12l-1 7 9-4C26 35 34 29 34 19 34 10 27 4 17 4Z'
      />
      <path
        fill='var(--color-sheet)'
        d='M17.5 8Q18 18 27 19Q18 20 17.5 29Q16.5 20 8 19Q16.5 18 17.5 8Z'
      />
      <path
        d='M32 0Q32.7 6 39 7Q32.7 8 32 14Q31 8 25 7Q31 6 32 0Z'
        fill='#df0072'
        stroke='var(--color-sheet)'
        strokeWidth={3.5}
        paintOrder='stroke'
      />
    </svg>
  );
}

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <html
      lang='en'
      suppressHydrationWarning
      className={`${spectral.variable} ${barlow.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className='min-h-screen bg-sheet font-serif text-lg text-ink antialiased'>
        {/* Sticky: the links stay in reach without scrolling back up. */}
        <header className='sticky top-0 z-40 border-b border-line bg-white font-ui text-night'>
          <div className='mx-auto flex h-20 max-w-[1256px] items-center px-12 max-[1100px]:px-8 max-[820px]:h-[70px] max-[820px]:px-6 max-[640px]:h-[66px] max-[640px]:px-[18px] max-[365px]:px-3'>
            <Link
              href='/'
              className='flex items-center gap-2.5 font-display text-[1.625rem] font-bold tracking-[-1px] whitespace-nowrap max-[820px]:text-[1.375rem] max-[640px]:gap-[7px] max-[640px]:text-[1.3125rem] max-[365px]:text-[1.0625rem] max-[365px]:gap-1'
            >
              <Logo />
              AI Help Center
            </Link>
            <MainNav />
            {/* A landmark: below 1000px the main links live in this menu. */}
            <nav
              aria-label='Account'
              className='ml-5 flex h-[26px] items-center gap-3 border-l border-line pl-4 max-[1150px]:ml-3 max-[1150px]:gap-1 max-[1150px]:pl-2 max-[1000px]:ml-auto max-[1000px]:border-0 max-[1000px]:pl-0 max-[480px]:gap-0'
            >
              <ThemePicker />
              <AccountNav />
            </nav>
          </div>
        </header>
        <div className='mx-auto max-w-[76rem] px-5 pb-16 sm:px-10 lg:px-14'>
          {children}
        </div>
      </body>
    </html>
  );
}
