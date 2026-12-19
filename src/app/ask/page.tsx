import type { ReactNode } from 'react';

import { OwnPageSection } from '@/components/start-session-form';

import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Ask a page' };

export default function AskPage(): ReactNode {
  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <OwnPageSection heading='h1' title='Ask a page' priority />
    </main>
  );
}
