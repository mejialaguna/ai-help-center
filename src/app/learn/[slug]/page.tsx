import { cache } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { LessonReader } from '@/components/lesson-reader';
import type { LessonTurn } from '@/components/lesson-reader';
import { env } from '@/env';
import { LEVELS } from '@/lib/ai/prompts';
import type { LessonLevel } from '@/lib/ai/types';
import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import type { Owner } from '@/lib/owner';
import { getSession, listTurns } from '@/lib/sources/sessions';
import type { HelpSession } from '@/lib/sources/sessions';

import type { Metadata } from 'next';

// Lessons belong to one person and expire, so this page is never
// prerendered.
export const dynamic = 'force-dynamic';

interface Found {
  session: HelpSession;
  owner: Owner;
  level: LessonLevel;
}

/** The lesson for this browser's owner. One lookup per page render. */
const load = cache(async (slug: string): Promise<Found | undefined> => {
  const db = await getDb();
  const owner = await currentOwner(db);
  const session = await getSession(db, slug, owner);
  if (!session || !owner || session.source.kind !== 'lesson') {
    return undefined;
  }
  return { session, owner, level: session.source.level };
});

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const found = await load((await params).slug);
  return found
    ? {
        title: found.session.name ?? found.session.article.title,
        robots: { index: false, follow: false },
      }
    : {};
}

function SourceLine({ session, owner, level }: Found): ReactNode {
  return (
    <div className='mt-5 max-w-[38rem] border-t border-ink pt-3 font-label text-[1.0625rem] text-muted'>
      <p>
        Lesson · {LEVELS[level].label} level. Kept until{' '}
        <time dateTime={session.expiresAt.toISOString()}>
          {session.expiresAt.toLocaleString('en-US', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'UTC',
          })}{' '}
          UTC
        </time>{' '}
        in{' '}
        <Link href='/sessions' className='link text-ink'>
          My sessions
        </Link>
        .
        {owner.kind === 'visitor' &&
          ' Sign in to keep your sessions for 30 days.'}
      </p>
    </div>
  );
}

export default async function LessonPage({
  params,
}: PageProps): Promise<ReactNode> {
  const found = await load((await params).slug);
  if (!found) {
    notFound();
  }
  const { session, level } = found;
  const turns = await listTurns(await getDb(), session.id);
  const history: LessonTurn[] = turns.flatMap((turn) =>
    turn.kind === 'summary'
      ? []
      : [
          {
            kind: turn.kind,
            question: turn.question,
            answer: turn.answer,
            refused: turn.status === 'refused',
            truncated: turn.status === 'truncated',
            fallback: turn.fallback,
            ...(turn.quiz ? { quiz: turn.quiz } : {}),
          },
        ],
  );
  return (
    <LessonReader
      slug={session.article.slug}
      subject={session.article.title}
      level={level}
      history={history}
      notice={<SourceLine {...found} />}
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
