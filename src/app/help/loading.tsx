import type { ReactNode } from 'react';

export default function Loading(): ReactNode {
  return (
    <main role='status' className='py-8 font-ui text-base text-dim'>
      Opening your article…
      <div
        aria-hidden='true'
        className='mt-6 grid gap-10 motion-safe:animate-pulse min-[820px]:grid-cols-[1fr_36%]'
      >
        <div className='space-y-5'>
          <div className='mb-10 h-12 w-4/5 rounded-lg bg-line' />
          <div className='h-4 rounded bg-line' />
          <div className='h-4 rounded bg-line' />
          <div className='h-4 w-2/3 rounded bg-line' />
        </div>
        <div className='h-80 rounded-2xl border border-line bg-paper max-[820px]:hidden' />
      </div>
    </main>
  );
}
