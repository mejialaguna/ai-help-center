import type { ReactNode } from 'react';

import { cookies } from 'next/headers';
import Image from 'next/image';
import { redirect } from 'next/navigation';

import { AccountRequests } from '@/components/account-requests';
import {
  adminFromCookieHeader,
  listAccountRequests,
  listUsers,
} from '@/lib/admin';
import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import { env } from '@/env';
import { utcDay } from '@/lib/usage';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Account requests',
  robots: { index: false, follow: false },
};

export default async function AdminRequestsPage(): Promise<ReactNode> {
  const db = await getDb();
  const cookieHeader = (await cookies()).toString();
  const admin = await adminFromCookieHeader(db, cookieHeader);
  if (!admin) {
    redirect('/login');
  }
  await cleanupIfDue(db).catch(() => false);
  const [requests, people] = await Promise.all([
    listAccountRequests(db),
    listUsers(db, utcDay()),
  ]);
  // A user's Reset password opens their pending reset request, if any.
  const pendingReset = new Map(
    requests
      .filter(
        (request) => request.status === 'pending' && request.kind === 'reset',
      )
      .map((request) => [request.email.toLowerCase(), request.id]),
  );

  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <section className='flex items-center justify-between gap-6 pt-8 pb-[18px] max-[1020px]:py-[38px] max-[820px]:gap-2 max-[760px]:pb-6 max-[640px]:relative max-[640px]:block max-[640px]:pt-[33px] max-[640px]:pb-5'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[640px]:mb-5 max-[640px]:max-w-[72%] max-[640px]:text-[clamp(1.85rem,7.7vw,2.75rem)] max-[640px]:tracking-[-0.047em]'>
            Account requests
          </h1>
          <p className='text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base'>
            Review new seats and password resets, and manage user access. Signed
            in as{' '}
            <strong className='font-semibold text-night'>
              {admin.username}
            </strong>
            .
          </p>
        </div>
        <Image
          src='/admin-hero.svg'
          alt=''
          width={294}
          height={146}
          priority
          className='mr-[2.4%] h-auto w-[28%] max-w-[300px] flex-none max-[1020px]:mr-0 max-[820px]:w-[30%] max-[640px]:absolute max-[640px]:top-[22px] max-[640px]:right-0 max-[640px]:w-[25%] max-[640px]:max-w-[117px]'
        />
      </section>
      <AccountRequests
        requests={requests.map((request) => ({
          id: request.id,
          email: request.email,
          kind: request.kind,
          status: request.status,
          createdAt: request.createdAt.getTime(),
          decidedAt: request.decidedAt?.getTime() ?? null,
        }))}
        users={people.map((person) => ({
          id: person.id,
          username: person.username,
          email: person.email,
          role: person.role,
          mustChangePassword: person.mustChangePassword,
          active: person.deactivatedAt === null,
          dailyBudgetUsd: person.dailyBudgetUsd,
          customBudget: person.customBudget,
          spentTodayUsd: person.spentTodayUsd,
          self: person.id === admin.id,
          pendingResetId:
            person.role === 'admin'
              ? null
              : (pendingReset.get(person.email.toLowerCase()) ?? null),
        }))}
        defaultUsd={env.USER_DAILY_BUDGET_USD}
        dailyLimit={env.USER_DAILY_LIMIT}
      />
    </main>
  );
}
