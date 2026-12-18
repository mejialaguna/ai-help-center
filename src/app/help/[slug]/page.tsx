import { cache } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { ArticleReader } from '@/components/article-reader';
import { PartialWarning } from '@/components/partial-warning';
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import type { Owner } from '@/lib/owner';
import { getSession, listTurns } from '@/lib/sources/sessions';
import type { HelpSession } from '@/lib/sources/sessions';

import type { Metadata } from 'next';

// Sessions belong to one person and expire, so this page is never
// prerendered.
export const dynamic = 'force-dynamic';

/** The session for this browser's owner. One lookup per page render. */
const load = cache(
  async (
    slug: string,
  ): Promise<{ session: HelpSession; owner: Owner } | undefined> => {
    const db = await getDb();
    const owner = await currentOwner(db);
    const session = await getSession(db, slug, owner);
    return session && owner ? { session, owner } : undefined;
  },
);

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

function SourceNotice({
  session,
  owner,
}: {
  session: HelpSession;
  owner: Owner;
}): ReactNode {
  return (
    <>
      <PartialWarning
        limits={session.limits}
        kind={session.source.kind === 'url' ? 'url' : 'text'}
      />
      <SourceLine session={session} owner={owner} />
    </>
  );
}

function SourceLine({
  session,
  owner,
}: {
  session: HelpSession;
  owner: Owner;
}): ReactNode {
  return (
    <div className='mt-5 border-t border-ink pt-3 font-label text-[1.0625rem] text-muted'>
      <p>
        {session.source.kind === 'url' ? (
          <>
            Read from{' '}
            <a
              href={session.source.url}
              target='_blank'
              rel='noopener noreferrer nofollow'
              className='link break-all text-ink'
            >
              {session.source.url}
            </a>
            .
          </>
        ) : (
          'Text you pasted.'
        )}{' '}
        Kept until{' '}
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

export default async function HelpSessionPage({
  params,
}: PageProps): Promise<ReactNode> {
  const found = await load((await params).slug);
  if (!found) {
    notFound();
  }
  const { session, owner } = found;
  if (session.source.kind === 'lesson') {
    redirect(`/learn/${session.article.slug}`);
  }
  const turns = await listTurns(await getDb(), session.id);
  return (
    <ArticleReader
      article={session.article}
      history={turns.flatMap((turn) =>
        turn.kind === 'lesson'
          ? []
          : [
              {
                kind: turn.kind,
                question: turn.question,
                answer: turn.answer,
                citedParagraphs: turn.citedParagraphs,
                refused: turn.status === 'refused',
                fallback: turn.fallback,
              },
            ],
      )}
      notice={<SourceNotice session={session} owner={owner} />}
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
