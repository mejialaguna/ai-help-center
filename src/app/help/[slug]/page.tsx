import { cache } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { ArticleReader } from '@/components/article-reader';
import { AttachedFile } from '@/components/attached-file';
import { PartialWarning } from '@/components/partial-warning';
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import type { Owner } from '@/lib/owner';
import {
  getSession,
  keptShare,
  listTurns,
  sessionFileInfo,
} from '@/lib/sources/sessions';
import type { HelpSession, SessionFileInfo } from '@/lib/sources/sessions';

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
  file,
}: {
  session: HelpSession;
  owner: Owner;
  file: SessionFileInfo | undefined;
}): ReactNode {
  return (
    <>
      <PartialWarning
        limits={session.limits}
        kind={session.source.kind === 'lesson' ? 'text' : session.source.kind}
      />
      <SourceLine session={session} owner={owner} />
      {file && <AttachedFile slug={session.article.slug} file={file} />}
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
    <div className='mt-4 rounded-[11px] border border-[#e6e3ea] bg-[#f9f8fb] px-4 py-3.5 text-[0.9375rem] leading-[1.6] text-[#4c4b57]'>
      <p>
        {session.source.kind === 'url' ? (
          <>
            Read from{' '}
            <a
              href={session.source.url}
              target='_blank'
              rel='noopener noreferrer nofollow'
              className='break-all text-[#a90056] underline underline-offset-[3px]'
            >
              {session.source.url}
            </a>
            .
          </>
        ) : session.source.kind === 'file' ? (
          'Read from the file you uploaded.'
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
        <Link
          href='/sessions'
          className='text-[#a90056] underline underline-offset-[3px]'
        >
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
  const db = await getDb();
  const [turns, file] = await Promise.all([
    listTurns(db, session.id),
    sessionFileInfo(db, session.id),
  ]);
  return (
    <ArticleReader
      article={session.article}
      textShare={keptShare(session.limits)}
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
      notice={<SourceNotice session={session} owner={owner} file={file} />}
      crumb={{ href: '/sessions', label: 'My sessions' }}
      favorite={session.favorite}
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
