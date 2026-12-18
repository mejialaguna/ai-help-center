import type { ReactNode } from 'react';

import Link from 'next/link';

import { SessionControls } from '@/components/session-controls';
import { getDb } from '@/lib/db/client';
import { LEVELS } from '@/lib/ai/prompts';
import { currentOwner } from '@/lib/owner';
import { listSessions } from '@/lib/sources/sessions';
import type { SessionSummary } from '@/lib/sources/sessions';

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

function sourceLine(source: SessionSummary['source']): string {
  switch (source.kind) {
    case 'url':
      return source.url;
    case 'text':
      return 'Text you pasted';
    case 'lesson':
      return `Lesson · ${LEVELS[source.level].label} level`;
  }
}

function countLine(session: SessionSummary): string {
  if (session.source.kind === 'lesson') {
    // The lesson itself is one turn; the rest are follow-up questions.
    const questions = Math.max(session.turns - 1, 0);
    return questions === 1
      ? '1 follow-up question.'
      : `${questions} follow-up questions.`;
  }
  return session.turns === 1
    ? '1 question or summary.'
    : `${session.turns} questions and summaries.`;
}

export default async function MySessionsPage(): Promise<ReactNode> {
  const db = await getDb();
  const owner = await currentOwner(db);
  const sessions = await listSessions(db, owner);

  return (
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>My sessions</h1>
      <p className='mt-4 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
        {owner?.kind === 'user'
          ? 'Pages, text and lessons, with every question and answer. Each is kept for 30 days.'
          : 'Pages, text and lessons from this browser, with every question and answer. Each is kept for 24 hours. Sign in to keep them for 30 days.'}
      </p>

      {sessions.length === 0 ? (
        <p className='mt-10'>
          No sessions yet.{' '}
          <Link href='/' className='link'>
            Start one from the home page
          </Link>
          .
        </p>
      ) : (
        <ul className='mt-10 border-b border-ink'>
          {sessions.map((session) => (
            <li key={session.slug} className='border-t border-ink py-5'>
              <Link
                href={
                  session.source.kind === 'lesson'
                    ? `/learn/${session.slug}`
                    : `/help/${session.slug}`
                }
                className='text-2xl font-semibold hover:text-magenta-ink'
              >
                {session.name}
              </Link>
              <p className='mt-1 font-label text-base break-all text-muted'>
                {sourceLine(session.source)}
              </p>
              <p className='mt-1 font-label text-base text-muted'>
                {countLine(session)} Made {utc(session.createdAt)}. Kept until{' '}
                {utc(session.expiresAt)}.
              </p>
              <SessionControls slug={session.slug} name={session.name} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
