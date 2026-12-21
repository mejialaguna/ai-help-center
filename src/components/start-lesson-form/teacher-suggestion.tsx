'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { GENERAL, suggestTeacher } from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';

/**
 * While General AI is picked, names the subject teacher that fits what the
 * learner typed. The learner chooses: nothing changes until they click.
 * The live region is always there, so a screen reader hears the suggestion,
 * and after a click it says which teacher is now picked. The parent moves
 * focus: the button goes away when it is used.
 */
export function TeacherSuggestion({
  teachers,
  subject,
  teacher,
  onUse,
}: {
  /** The teachers a learner can pick. */
  teachers: TeacherCard[];
  subject: string;
  teacher: Teacher;
  onUse: (teacher: Teacher) => void;
}): ReactNode {
  const suggested = suggestTeacher(subject, teachers);
  const show = teacher === GENERAL && suggested !== GENERAL;
  const nameOf = (slug: Teacher): string =>
    teachers.find((card) => card.slug === slug)?.name ?? slug;
  // The teacher picked with the button, while it is still the one picked.
  const [used, setUsed] = useState<Teacher | null>(null);
  return (
    <div aria-live='polite'>
      {used !== null && used === teacher && (
        <p className='sr-only'>The {nameOf(used)} teacher is picked.</p>
      )}
      {show && (
        <p className='mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#fff6fa] px-4 py-3 text-sm text-[#523b47]'>
          <span>
            The <strong>{nameOf(suggested)}</strong> teacher fits this subject.
          </span>
          <button
            type='button'
            onClick={() => {
              setUsed(suggested);
              onUse(suggested);
            }}
            className='cursor-pointer font-semibold text-[#a60053] underline underline-offset-[3px]'
          >
            Use the {nameOf(suggested)} teacher
          </button>
        </p>
      )}
    </div>
  );
}
