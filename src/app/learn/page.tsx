import type { ReactNode } from 'react';

import { StartLessonForm } from '@/components/start-lesson-form';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Learn',
};

export default function LearnPage(): ReactNode {
  return (
    <main className='pt-10 pb-12'>
      <h1 className='page-title'>Learn</h1>
      <p className='mt-4 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
        Pick a subject and a level. The AI writes a short lesson in plain words,
        and you can ask follow-up questions.
      </p>
      <p className='note mt-4 max-w-[40rem] font-label text-[1.0625rem]'>
        Lessons come from the AI&rsquo;s own knowledge. They have no sources to
        check, so check important facts elsewhere.
      </p>
      <div className='mt-8 max-w-[52rem]'>
        <StartLessonForm />
      </div>
    </main>
  );
}
