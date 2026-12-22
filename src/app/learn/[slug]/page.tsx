import { cache } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';
import { notFound } from 'next/navigation';

import { AttachedFile } from '@/components/attached-file';
import { LessonReader } from '@/components/lesson-reader';
import { PartialWarning } from '@/components/partial-warning';
import type { LessonTurn } from '@/components/lesson-reader';
import { env } from '@/env';
import type { Teacher } from '@/lib/ai/teachers';
import { currentUser, requireUser } from '@/lib/current-user';
import { getDb } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { shortText } from '@/lib/short-text';
import {
  getSession,
  listTurns,
  sessionFileInfo,
  SHORT_TITLE_CHARS,
} from '@/lib/sources/sessions';
import { getTeacherProfile, lessonCards } from '@/lib/teachers/store';
import type { HelpSession } from '@/lib/sources/sessions';

import type { Metadata } from 'next';

// Lessons belong to one person and expire, so this page is never
// prerendered.
export const dynamic = 'force-dynamic';

interface Found {
  session: HelpSession;
  owner: Owner;
  teacher: Teacher;
}

/**
 * The signed-in user's lesson. One lookup per page render; the user comes
 * from currentUser(), which the sign-in check has already run this request
 * (it is cached per request). Learn is for accounts only, so a visitor's
 * lesson is not found.
 */
const load = cache(async (slug: string): Promise<Found | undefined> => {
  const db = await getDb();
  const user = await currentUser();
  const owner: Owner | null =
    user && !user.mustChangePassword ? { kind: 'user', userId: user.id } : null;
  const session = await getSession(db, slug, owner);
  if (!session || !owner || session.source.kind !== 'lesson') {
    return undefined;
  }
  return { session, owner, teacher: session.source.teacher };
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
        title:
          found.session.name ??
          shortText(found.session.article.title, SHORT_TITLE_CHARS),
        robots: { index: false, follow: false },
      }
    : {};
}

function SourceLine({ session, owner }: Found): ReactNode {
  return (
    <p>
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
        className='font-[550] text-night underline underline-offset-[3px] hover:text-[#b00056]'
      >
        My sessions
      </Link>
      .
      {owner.kind === 'visitor' &&
        ' Sign in to keep your sessions for 30 days.'}
    </p>
  );
}

export default async function LessonPage({
  params,
}: PageProps): Promise<ReactNode> {
  const { slug } = await params;
  // Learn is for signed-in accounts only.
  const user = await requireUser(`/learn/${slug}`);
  const found = await load(slug);
  if (!found) {
    notFound();
  }
  const { session } = found;
  const db = await getDb();
  const [turns, own, file] = await Promise.all([
    listTurns(db, session.id),
    getTeacherProfile(db, found.teacher),
    sessionFileInfo(db, session.id),
  ]);
  // The session's own teacher, even if an admin turned it off since.
  const teachers = await lessonCards(db, own);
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
      // The stored name, which the server compares; an unknown one shows
      // and teaches as General AI.
      teacher={found.teacher}
      // The one switch's teacher, saved when the lesson was made.
      {...(session.suggestedTeacher
        ? { suggestedTeacher: session.suggestedTeacher }
        : {})}
      teachers={teachers}
      history={history}
      notice={
        <>
          <SourceLine {...found} />
          {file && (
            <>
              <PartialWarning limits={session.limits} kind='file' lesson />
              <AttachedFile slug={session.article.slug} file={file} />
            </>
          )}
        </>
      }
      favorite={session.favorite}
      isAdmin={user.role === 'admin'}
      fromFile={Boolean(file)}
      demoMode={env.AI_PROVIDER === 'mock'}
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
    />
  );
}
