'use client';

import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { Icon } from '@/components/icons';
import { LEVELS } from '@/lib/ai/prompts';
import { TEACHER_STARTERS } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';
import { LESSON_LEVELS } from '@/lib/ai/types';
import type { LessonLevel } from '@/lib/ai/types';

import { TeacherCards } from './teacher-cards';
import { TeacherSuggestion } from './teacher-suggestion';

/**
 * The same limit as MAX_SUBJECT_CHARS in src/lib/sources/sessions.ts. That
 * module is server code, so a client component cannot import it.
 */
const MAX_SUBJECT_CHARS = 120;

/** A row of buttons that look like one switch; the pressed one is white. */
export const SEGMENTS =
  'flex flex-none gap-[3px] rounded-[10px] bg-[#f2f2f5] p-1 max-[700px]:w-full';
export const SEGMENT =
  'flex min-h-9 min-w-20 cursor-pointer items-center justify-center gap-[7px] rounded-[7px] border border-transparent px-[15px] text-[0.9375rem] font-[550] text-[#585862] hover:text-[#ab0054] aria-pressed:border-line aria-pressed:bg-white aria-pressed:font-[650] aria-pressed:text-night aria-pressed:shadow-[0_1px_3px_#1b152114] max-[700px]:min-w-0 max-[700px]:flex-1 max-[700px]:px-2';

export function StartLessonForm(): ReactNode {
  const router = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState('');
  const [teacher, setTeacher] = useState<Teacher>('general');
  const [level, setLevel] = useState<LessonLevel>('teen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    // Enter calls requestSubmit(), which ignores the disabled button: one
    // lesson per click.
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'lesson', subject, level, teacher }),
      });
      const payload = (await response.json().catch(() => null)) as {
        slug?: string;
        error?: string;
      } | null;
      if (!response.ok || !payload?.slug) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
        setBusy(false);
        return;
      }
      router.push(`/learn/${payload.slug}`);
    } catch {
      setError('The request failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void start(event)}>
      <TeacherCards value={teacher} onChange={setTeacher} />
      <h2 className='mb-3.5 font-display text-[1.625rem] leading-[1.25] font-bold tracking-[-0.035em] max-[700px]:text-[1.375rem]'>
        <label htmlFor='lesson-subject'>What would you like to learn?</label>
      </h2>
      <textarea
        ref={field}
        id='lesson-subject'
        value={subject}
        onChange={(event) => setSubject(event.target.value.replace(/\n/g, ' '))}
        onKeyDown={(event) => {
          // A subject is one line: Enter starts the lesson.
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        required
        minLength={2}
        maxLength={MAX_SUBJECT_CHARS}
        rows={2}
        aria-describedby='lesson-starters'
        placeholder='Enter a topic or ask a question…'
        className='block min-h-24 w-full resize-y rounded-xl border border-[#d6d5db] bg-white px-[18px] py-4 text-base leading-[1.55] placeholder:text-[#71717c] focus:border-rose focus:shadow-[0_0_0_3px_#dc006e12] focus:outline-none max-[700px]:min-h-[86px] max-[700px]:p-[13px]'
      />
      <TeacherSuggestion
        subject={subject}
        teacher={teacher}
        onUse={(next) => {
          setTeacher(next);
          // The suggestion button goes away: keep keyboard focus here.
          field.current?.focus();
        }}
      />
      <div className='mt-[13px] mb-[26px] flex flex-wrap items-center gap-3 text-sm text-dim max-[700px]:mb-5 max-[700px]:gap-[7px]'>
        <span id='lesson-starters'>Try a topic</span>
        <div className='flex flex-wrap gap-2 max-[700px]:gap-1.5'>
          {/* The chips follow the teacher picked above. */}
          {TEACHER_STARTERS[teacher].map((starter) => (
            <button
              key={starter.label}
              type='button'
              onClick={() => {
                setSubject(starter.subject);
                field.current?.focus();
              }}
              className='min-h-[33px] cursor-pointer rounded-[20px] border border-line px-[13px] py-[7px] text-sm font-medium text-[#46454f] hover:border-[#eda3c9] hover:bg-[#fff6fb] hover:text-[#ad0058] max-[700px]:px-2.5 max-[700px]:py-1.5 max-[700px]:text-[0.8125rem]'
            >
              {starter.label}
            </button>
          ))}
        </div>
      </div>

      <div className='flex items-center justify-between gap-4 max-[700px]:flex-col max-[700px]:items-stretch'>
        <div className='flex items-center gap-[18px] max-[700px]:w-full max-[700px]:gap-3'>
          <strong id='lesson-level-label' className='font-semibold'>
            Level
          </strong>
          <div
            role='group'
            aria-labelledby='lesson-level-label'
            className={`${SEGMENTS} max-[700px]:flex-1`}
          >
            {LESSON_LEVELS.map((value) => (
              <button
                key={value}
                type='button'
                aria-pressed={level === value}
                onClick={() => setLevel(value)}
                className={SEGMENT}
              >
                {LEVELS[value].label}
              </button>
            ))}
          </div>
        </div>
        <button
          type='submit'
          disabled={busy}
          className='inline-flex min-h-[50px] min-w-[177px] cursor-pointer items-center justify-center rounded-[9px] border border-night bg-night px-[19px] text-base font-semibold text-white hover:bg-[#36343f] disabled:cursor-not-allowed disabled:opacity-60'
        >
          {busy ? 'Starting…' : 'Start lesson'}
        </button>
      </div>

      {error && (
        <p
          role='alert'
          className='mt-4 text-[0.9375rem] font-semibold text-danger'
        >
          {error}
        </p>
      )}
      <p className='mt-5 flex items-start gap-2 text-sm text-dim max-[700px]:mt-[15px]'>
        <Icon name='lock' size={16} className='mt-0.5' />
        <span>
          A subject teacher stays the same for the whole session. General AI can
          switch once, after the lesson.
        </span>
      </p>
      <p className='mt-2 flex items-start gap-2 text-sm text-dim'>
        <Icon name='info' size={16} className='mt-0.5' />
        <span>
          Lessons come from the AI&rsquo;s own knowledge. They have no sources
          to check, so check important facts elsewhere.
        </span>
      </p>
    </form>
  );
}
