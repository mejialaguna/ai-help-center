import type { ReactNode } from 'react';

import { notFound } from 'next/navigation';

import { ArticleReader } from '@/components/article-reader';
import { PartialWarning } from '@/components/partial-warning';
import { env } from '@/env';
import { getSession } from '@/lib/sources/sessions';
import type { HelpSession } from '@/lib/sources/sessions';

import type { Metadata } from 'next';

// Sessions live in memory and expire, so this page is never prerendered.
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const session = getSession((await params).slug);
  return session ? { title: session.article.title } : {};
}

function SourceNotice({ session }: { session: HelpSession }): ReactNode {
  return (
    <>
      <PartialWarning limits={session.limits} kind={session.source.kind} />
      <SourceLine session={session} />
    </>
  );
}

function SourceLine({ session }: { session: HelpSession }): ReactNode {
  return (
    <div className='mt-4 rounded border border-stone-300 bg-white p-3 text-sm text-stone-700'>
      <p>
        {session.source.kind === 'url' ? (
          <>
            Read from{' '}
            <a
              href={session.source.url}
              target='_blank'
              rel='noopener noreferrer nofollow'
              className='break-all underline'
            >
              {session.source.url}
            </a>
            .
          </>
        ) : (
          'Text you pasted.'
        )}{' '}
        This session lasts 24 hours.
      </p>
    </div>
  );
}

export default async function HelpSessionPage({
  params,
}: PageProps): Promise<ReactNode> {
  const session = getSession((await params).slug);
  if (!session) {
    notFound();
  }
  return (
    <ArticleReader
      article={session.article}
      notice={<SourceNotice session={session} />}
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
