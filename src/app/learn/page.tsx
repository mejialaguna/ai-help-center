import type { ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';

import {
  HowSavingWorks,
  StartLessonForm,
} from '@/components/start-lesson-form';
import { env } from '@/env';
import { requireUser } from '@/lib/current-user';
import { getDb } from '@/lib/db/client';
import { textLimitsOf, uploadLimitsOf } from '@/lib/sources/limits';
import { listMyTeacherRequests } from '@/lib/teachers/request-queries';
import { listActiveCards } from '@/lib/teachers/store';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Learn',
};

export default async function LearnPage(): Promise<ReactNode> {
  // Learn is for signed-in accounts only.
  const user = await requireUser('/learn');
  const db = await getDb();
  const [teachers, requests] = await Promise.all([
    listActiveCards(db),
    listMyTeacherRequests(db, user.id),
  ]);
  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night sm:max-lg:-mx-[15px]'>
      <section className='flex items-center justify-between gap-6 pt-2 pb-6 max-[700px]:relative max-[700px]:block max-[700px]:pt-6'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[700px]:mb-5 max-[640px]:text-[clamp(2.1rem,9.8vw,2.8rem)]'>
            Learn
          </h1>
          <p className='text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base'>
            Explore a topic with a short lesson or ask a question in chat.
          </p>
        </div>
        <Image
          src='/learn-hero.svg'
          alt=''
          width={294}
          height={146}
          priority
          className='h-auto w-[28%] max-w-[294px] flex-none max-[700px]:absolute max-[700px]:top-3 max-[700px]:right-0 max-[700px]:w-[32%] max-[700px]:max-w-[145px]'
        />
      </section>
      <div>
        <StartLessonForm
          teachers={teachers}
          requests={requests.map((request) => ({
            ...request,
            createdAt: request.createdAt.getTime(),
          }))}
          demoMode={env.AI_PROVIDER === 'mock'}
          maxFileBytes={uploadLimitsOf(user).maxBytes}
          maxSubjectChars={textLimitsOf(user).subject}
        />
        <div className='mt-[26px] border-t border-line pt-[19px] text-sm leading-[1.7] text-dim'>
          <p>
            Find your lessons in{' '}
            <Link
              href='/sessions'
              className='font-[550] text-night underline underline-offset-[3px] hover:text-[#b00056]'
            >
              My sessions
            </Link>
            . <HowSavingWorks />
          </p>
        </div>
      </div>
    </main>
  );
}
