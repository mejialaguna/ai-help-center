import type { ReactNode } from 'react';

import Link from 'next/link';

import { SessionControls } from '@/components/session-controls';
import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import { listSessions } from '@/lib/sources/sessions';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My sessions',
  robots: { index: false, follow: false },
};

function utc(date: Date): string {
  return `${date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  })} UTC`;
}

export default async function MySessionsPage(): Promise<ReactNode> {
  const db = await getDb();
  const owner = await currentOwner(db);
  const sessions = await listSessions(db, owner);

  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>My sessions</h1>
      <p className='mt-3 max-w-xl text-stone-700'>
        {owner?.kind === 'user'
          ? 'Pages and text you brought, with every question and answer. Each is kept for 30 days.'
          : 'Pages and text you brought in this browser, with every question and answer. Each is kept for 24 hours. Sign in to keep them for 30 days.'}
      </p>

      {sessions.length === 0 ? (
        <p className='mt-8 text-stone-700'>
          No sessions yet.{' '}
          <Link href='/' className='font-semibold underline'>
            Start one from the home page
          </Link>
          .
        </p>
      ) : (
        <ul className='mt-8 space-y-4'>
          {sessions.map((session) => (
            <li
              key={session.slug}
              className='rounded-lg border border-stone-300 bg-white p-4'
            >
              <Link
                href={`/help/${session.slug}`}
                className='font-serif text-xl font-bold hover:underline'
              >
                {session.name}
              </Link>
              <p className='mt-1 text-sm break-all text-stone-600'>
                {session.source.kind === 'url'
                  ? session.source.url
                  : 'Text you pasted'}
              </p>
              <p className='mt-1 text-sm text-stone-600'>
                {session.turns === 1
                  ? '1 question or summary'
                  : `${session.turns} questions and summaries`}{' '}
                · made {utc(session.createdAt)} · kept until{' '}
                {utc(session.expiresAt)}
              </p>
              <SessionControls slug={session.slug} name={session.name} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
