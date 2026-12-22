import type { ReactNode } from 'react';

import Image from 'next/image';

import { SessionLibrary } from '@/components/session-library';
import { currentUser } from '@/lib/current-user';
import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import { textLimitsOf } from '@/lib/sources/limits';
import { listSessions } from '@/lib/sources/sessions';
import { listTeacherRecords, teacherNames, toCard } from '@/lib/teachers/store';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My sessions',
  robots: { index: false, follow: false },
};

export default async function MySessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}): Promise<ReactNode> {
  const savedFirst = (await searchParams).saved === '1';
  const db = await getDb();
  const owner = await currentOwner(db);
  const [sessions, teachers, user] = await Promise.all([
    listSessions(db, owner),
    listTeacherRecords(db),
    currentUser(),
  ]);
  const names = teacherNames(teachers);

  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <section className='flex items-center justify-between gap-6 pt-8 pb-[26px] max-[1020px]:py-[38px] max-[820px]:gap-2 max-[640px]:relative max-[640px]:block max-[640px]:pt-[35px] max-[640px]:pb-6'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[640px]:mb-5 max-[640px]:text-[clamp(2.1rem,9.8vw,2.8rem)]'>
            My sessions
          </h1>
          <p className='text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base max-[640px]:max-w-[70%]'>
            {owner?.kind === 'user' ? (
              <>
                Your questions, answers, and summaries are saved for{' '}
                <strong className='font-semibold text-night'>30 days.</strong>
              </>
            ) : (
              <>
                Your questions, answers, and summaries are saved in this browser
                for{' '}
                <strong className='font-semibold text-night'>24 hours.</strong>{' '}
                Sign in to keep them for 30 days.
              </>
            )}
          </p>
        </div>
        <Image
          src='/sessions-hero.svg'
          alt=''
          width={294}
          height={146}
          priority
          className='mr-[2.4%] h-auto w-[28%] max-w-[300px] max-[1020px]:mr-0 max-[820px]:w-[30%] max-[640px]:absolute max-[640px]:top-[22px] max-[640px]:right-0 max-[640px]:w-[29%] max-[640px]:max-w-[122px]'
        />
      </section>
      <SessionLibrary
        // A new key when the Saved link is followed from this same page.
        key={savedFirst ? 'saved' : 'all'}
        savedFirst={savedFirst}
        canLearn={owner?.kind === 'user'}
        maxSubjectChars={textLimitsOf(user).subject}
        teachers={teachers
          .filter((teacher) => teacher.status === 'active')
          .map(toCard)}
        items={sessions.map((session) => ({
          slug: session.slug,
          name: session.name,
          source: session.source,
          ...(session.source.kind === 'lesson'
            ? { teacherName: names.get(session.source.teacher) ?? 'General AI' }
            : {}),
          questions: session.questions,
          favorite: session.favorite,
          createdAt: session.createdAt.getTime(),
          expiresAt: session.expiresAt.getTime(),
        }))}
      />
    </main>
  );
}
