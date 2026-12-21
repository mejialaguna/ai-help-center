'use client';

import { useRef } from 'react';
import type { ReactNode } from 'react';

import { GENERAL } from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';

import { TeacherSuggestion } from './teacher-suggestion';

/**
 * The teacher picker in the New session dialog: the same teachers and the
 * same suggestion as the cards on /learn. General AI unless the learner
 * picks another.
 */
export function TeacherSelect({
  teachers,
  subject,
  value,
  onChange,
}: {
  /** The teachers a learner can pick, in order. */
  teachers: TeacherCard[];
  subject: string;
  value: Teacher;
  onChange: (teacher: Teacher) => void;
}): ReactNode {
  const select = useRef<HTMLSelectElement>(null);
  return (
    <div>
      <label className='flex flex-wrap items-center gap-3 font-semibold'>
        Teacher
        <select
          ref={select}
          value={value}
          onChange={(event) =>
            onChange(
              teachers.find((card) => card.slug === event.target.value)?.slug ??
                GENERAL,
            )
          }
          className='min-h-11 min-w-0 cursor-pointer rounded-[9px] border border-[#d6d5db] bg-white px-3 text-base font-medium text-night focus:outline-2 focus:outline-offset-1 focus:outline-rose'
        >
          {teachers.map((card) => (
            <option key={card.slug} value={card.slug}>
              {card.name}
            </option>
          ))}
        </select>
      </label>
      <TeacherSuggestion
        teachers={teachers}
        subject={subject}
        teacher={value}
        onUse={(next) => {
          onChange(next);
          // The suggestion button goes away: focus the select, which now
          // shows the teacher.
          select.current?.focus();
        }}
      />
      <p className='mt-2 text-sm text-dim'>
        A subject teacher stays the same for the whole session. General AI can
        switch once, after the lesson.
      </p>
    </div>
  );
}
