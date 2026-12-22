import type { ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';

// Standalone fixtures. Keep this route independent of admin components and data.
const metrics = [
  ['Median latency', '840 ms', '95th percentile · 2.1 s'],
  ['Tokens', '120,000', '100,000 input · 20,000 output'],
  ['Cost per request', '$0.0024', '$0.24 total'],
  ['Cache hit rate', '30%', '30 of 100 requests'],
  ['Eval results', '48 / 50', '2 missed citations'],
  ['Errors', '2%', '2 timeouts'],
];

export default function DashboardPreview(): ReactNode {
  return (
    <main className='py-8 font-ui text-base text-night'>
      <Link href='/demo' className='link text-sm font-semibold'>
        Back to demo
      </Link>
      <div className='my-8 flex items-center justify-between gap-6'>
        <div>
          <p className='font-semibold text-rose-ink'>
            Read-only demo · Synthetic data only
          </p>
          <h1 className='my-3 font-display text-4xl font-bold tracking-tight sm:text-6xl'>
            AI Dashboard preview
          </h1>
          <p className='max-w-xl text-dim'>
            These invented numbers illustrate a day with 100 requests. No live
            activity or user information appears here.
          </p>
        </div>
        <Image
          src='/dashboard-hero.svg'
          width={294}
          height={146}
          alt=''
          className='hidden w-1/4 sm:block'
        />
      </div>
      <dl className='grid gap-4 sm:grid-cols-2 lg:grid-cols-3'>
        {metrics.map(([label, value, detail]) => (
          <div key={label} className='rounded-2xl border border-line p-5'>
            <dt className='font-semibold'>{label}</dt>
            <dd className='my-2 font-display text-4xl tracking-tight tabular-nums'>
              {value}
            </dd>
            <dd className='text-sm text-dim'>{detail}</dd>
          </div>
        ))}
      </dl>
      <section className='mt-4 rounded-2xl border border-line bg-paper p-6'>
        <h2 className='mb-4 font-display text-2xl font-bold'>Model usage</h2>
        <div
          className='mb-3 flex h-3 overflow-hidden rounded-full bg-cyan'
          aria-hidden='true'
        >
          <span className='w-[70%] bg-rose' />
        </div>
        <div className='flex flex-wrap justify-between gap-2 text-sm font-medium'>
          <p>Model A · 49 calls (70%)</p>
          <p>Model B · 21 calls (30%)</p>
        </div>
      </section>
    </main>
  );
}
