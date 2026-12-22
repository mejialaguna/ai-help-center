import type { ReactNode } from 'react';

import { cookies } from 'next/headers';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AccountRequests } from '@/components/account-requests';
import { AgentList, TeacherRequestList } from '@/components/teacher-admin';
import {
  adminFromCookieHeader,
  listAccountRequests,
  listUsers,
} from '@/lib/admin';
import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import { env } from '@/env';
import { listTeacherRequests } from '@/lib/teachers/request-queries';
import { listTeacherRecords } from '@/lib/teachers/store';
import { utcDay } from '@/lib/usage';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Requests',
  robots: { index: false, follow: false },
};

const TABS = [
  {
    value: 'accounts',
    label: 'Accounts',
    title: 'Account requests',
    intro: 'Review new seats and password resets, and manage user access.',
  },
  {
    value: 'teachers',
    label: 'Teacher requests',
    title: 'Teacher requests',
    intro:
      'See what learners asked for, what the AI decided, and approve the subjects that need you.',
  },
  {
    value: 'agents',
    label: 'Agents',
    title: 'Agents',
    intro:
      'Every teacher on the site. Update one to change what it says; each save is a new version.',
  },
] as const;

type Tab = (typeof TABS)[number];

export default async function AdminRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}): Promise<ReactNode> {
  const db = await getDb();
  const cookieHeader = (await cookies()).toString();
  const admin = await adminFromCookieHeader(db, cookieHeader);
  if (!admin) {
    redirect('/login');
  }
  const asked = (await searchParams).tab;
  const tab: Tab = TABS.find((one) => one.value === asked) ?? TABS[0];
  await cleanupIfDue(db).catch(() => false);
  if (tab.value === 'teachers' || tab.value === 'agents') {
    return (
      <Page admin={admin.username} tab={tab}>
        {tab.value === 'teachers' ? (
          <TeacherRequests db={db} />
        ) : (
          <Agents db={db} />
        )}
      </Page>
    );
  }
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
    <Page admin={admin.username} tab={tab}>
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
          uploadCapped: person.uploadCapped,
          uploadMaxBytes: person.uploadMaxBytes,
          uploadMaxChars: person.uploadMaxChars,
          questionMaxChars: person.questionMaxChars,
          subjectMaxChars: person.subjectMaxChars,
          followupMaxChars: person.followupMaxChars,
          self: person.id === admin.id,
          pendingResetId:
            person.role === 'admin'
              ? null
              : (pendingReset.get(person.email.toLowerCase()) ?? null),
        }))}
        defaultUsd={env.USER_DAILY_BUDGET_USD}
        dailyLimit={env.USER_DAILY_LIMIT}
      />
    </Page>
  );
}

async function TeacherRequests({
  db,
}: {
  db: Awaited<ReturnType<typeof getDb>>;
}): Promise<ReactNode> {
  const [requests, teachers] = await Promise.all([
    listTeacherRequests(db),
    listTeacherRecords(db),
  ]);
  const names = new Map(
    teachers.map((teacher) => [teacher.slug, teacher.name]),
  );
  return (
    <TeacherRequestList
      requests={requests.map((request) => ({
        id: request.id,
        type: request.type,
        details: request.details,
        status: request.status,
        review: request.review,
        teacherSlug: request.teacherSlug,
        teacherName: request.teacherSlug
          ? (names.get(request.teacherSlug) ?? null)
          : null,
        error: request.error,
        requester: request.requester,
        decidedByKind: request.decidedByKind,
        decidedByName: request.decidedByName,
        decidedAt: request.decidedAt?.getTime() ?? null,
        costUsd: request.costUsd,
        createdAt: request.createdAt.getTime(),
        stuck: request.stuck,
      }))}
    />
  );
}

async function Agents({
  db,
}: {
  db: Awaited<ReturnType<typeof getDb>>;
}): Promise<ReactNode> {
  const teachers = await listTeacherRecords(db);
  return (
    <AgentList
      agents={teachers.map((teacher) => ({
        id: teacher.id,
        slug: teacher.slug,
        name: teacher.name,
        focus: teacher.focus,
        role: teacher.role,
        steps: teacher.steps,
        rules: teacher.rules,
        example: teacher.example,
        starters: teacher.starters,
        keywords: teacher.keywords,
        icon: teacher.icon,
        tone: teacher.tone,
        status: teacher.status,
        origin: teacher.origin,
        version: teacher.version,
        updatedAt: teacher.updatedAt.getTime(),
        updatedByName: teacher.updatedByName,
      }))}
    />
  );
}

/** The heading, the tabs, and the tab's content. */
function Page({
  admin,
  tab,
  children,
}: {
  admin: string | null;
  tab: Tab;
  children: ReactNode;
}): ReactNode {
  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <section className='flex items-center justify-between gap-6 pt-8 pb-[18px] max-[1020px]:py-[38px] max-[820px]:gap-2 max-[760px]:pb-6 max-[640px]:relative max-[640px]:block max-[640px]:pt-[33px] max-[640px]:pb-5'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[640px]:mb-5 max-[640px]:max-w-[72%] max-[640px]:text-[clamp(1.85rem,7.7vw,2.75rem)] max-[640px]:tracking-[-0.047em]'>
            {tab.title}
          </h1>
          <p className='text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base'>
            {tab.intro} Signed in as{' '}
            <strong className='font-semibold text-night'>{admin}</strong>.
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
      <nav aria-label='Request lists' className='mb-6 border-b border-line'>
        <ul className='-mb-px flex gap-1 overflow-x-auto'>
          {TABS.map((one) => (
            <li key={one.value}>
              <Link
                href={`/admin/requests?tab=${one.value}`}
                aria-current={one.value === tab.value ? 'page' : undefined}
                // The ring is drawn inside the link: the scrolling list
                // would cut off a ring drawn outside it.
                className='inline-flex min-h-11 items-center border-b-2 border-transparent px-4 focus-visible:-outline-offset-3 text-[0.9375rem] font-medium whitespace-nowrap text-[#51505b] hover:text-night aria-[current=page]:border-rose aria-[current=page]:font-semibold aria-[current=page]:text-night max-[640px]:px-3 max-[640px]:text-sm'
              >
                {one.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </main>
  );
}
