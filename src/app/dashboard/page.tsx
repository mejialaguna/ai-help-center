import type { ReactNode } from 'react';

import Image from 'next/image';
import { notFound } from 'next/navigation';

import { AiDashboard, requestRow } from '@/components/ai-dashboard';
import { env } from '@/env';
import { requireUser } from '@/lib/current-user';
import { loadStoredStats } from '@/lib/dashboard-data';
import { recentMetrics, summarizeMetrics } from '@/lib/metrics';

import type { Metadata } from 'next';

// Metrics change with every request, so this page is never prerendered.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'AI dashboard' };

export default async function DashboardPage(): Promise<ReactNode> {
  // The AI dashboard is for admins only. Anyone else gets a not-found page.
  const user = await requireUser('/dashboard');
  if (user.role !== 'admin') {
    notFound();
  }
  const stored = await loadStoredStats();

  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <section className='flex items-center justify-between gap-6 pt-[26px] pb-5 max-[640px]:relative max-[640px]:block max-[640px]:pt-[33px] max-[640px]:pb-[17px]'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[640px]:mb-[21px] max-[640px]:max-w-[72%] max-[640px]:text-[clamp(1.85rem,8.9vw,2.85rem)]'>
            AI dashboard
          </h1>
          <p className='text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base'>
            Monitor AI usage, speed and spending.
          </p>
        </div>
        <Image
          src='/dashboard-hero.svg'
          alt=''
          width={294}
          height={146}
          priority
          className='mr-[2.4%] h-auto w-[28%] max-w-[300px] flex-none max-[1020px]:mr-0 max-[820px]:w-[30%] max-[640px]:absolute max-[640px]:top-[22px] max-[640px]:right-0 max-[640px]:w-[27%] max-[640px]:max-w-[117px]'
        />
      </section>
      <AiDashboard
        allServers={stored}
        thisServer={{
          summary: summarizeMetrics(),
          // Mapped here, on the server: the rows carry no provider or model.
          recent: recentMetrics(25).map(requestRow),
          demoMode: env.AI_PROVIDER === 'mock',
          rateLimitPerMinute: env.AI_RATE_LIMIT_PER_MINUTE,
        }}
        isAdmin
      />
    </main>
  );
}
