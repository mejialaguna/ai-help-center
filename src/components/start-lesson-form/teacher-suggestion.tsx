'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { suggestTeacher, TEACHER_NAMES } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';

/**
 * While General AI is picked, names the subject teacher that fits what the
 * learner typed. The learner chooses: nothing changes until they click.
 * The live region is always there, so a screen reader hears the suggestion,
 * and after a click it says which teacher is now picked. The parent moves
 * focus: the button goes away when it is used.
 */
export function TeacherSuggestion({
  subject,
  teacher,
  onUse,
}: {
  subject: string;
  teacher: Teacher;
  onUse: (teacher: Teacher) => void;
}): ReactNode {
  const suggested = suggestTeacher(subject);
  const show = teacher === 'general' && suggested !== 'general';
  // The teacher picked with the button, while it is still the one picked.
  const [used, setUsed] = useState<Teacher | null>(null);
  return (
    <div aria-live='polite'>
      {used !== null && used === teacher && (
        <p className='sr-only'>The {TEACHER_NAMES[used]} teacher is picked.</p>
      )}
      {show && (
        <p className='mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#fff6fa] px-4 py-3 text-sm text-[#523b47]'>
          <span>
            The <strong>{TEACHER_NAMES[suggested]}</strong> teacher fits this
            subject.
          </span>
          <button
            type='button'
            onClick={() => {
              setUsed(suggested);
              onUse(suggested);
            }}
            className='cursor-pointer font-semibold text-[#a60053] underline underline-offset-[3px]'
          >
            Use the {TEACHER_NAMES[suggested]} teacher
          </button>
        </p>
      )}
    </div>
  );
}
