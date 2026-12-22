'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { Icon } from '@/components/icons';
import { GENERAL } from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';

import { RequestTeacher } from './request-teacher';
import { TeacherCards } from './teacher-cards';
import { TeacherSuggestion } from './teacher-suggestion';

import type { MyTeacherRequest } from './request-teacher';

/**
 * The same limit as MAX_SUBJECT_CHARS in src/lib/sources/sessions.ts. That
 * module is server code, so a client component cannot import it.
 */
const MAX_SUBJECT_CHARS = 1000;

export function StartLessonForm({
  teachers,
  requests = [],
  demoMode = false,
}: {
  /** The teachers a learner can pick, in order. */
  teachers: TeacherCard[];
  /** The learner's own newest teacher requests. */
  requests?: MyTeacherRequest[];
  /** True when no AI model is on (AI_PROVIDER=mock): no AI badges. */
  demoMode?: boolean;
}): ReactNode {
  const router = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState('');
  const [teacher, setTeacher] = useState<Teacher>(GENERAL);
  // A teacher picked from a request moves focus to the subject field. In an
  // effect, so it runs after the request pop-up has closed and given focus
  // back to the button that opened it; while the pop-up is open the field
  // cannot take focus.
  const [focusAsks, setFocusAsks] = useState(0);
  useEffect(() => {
    if (focusAsks > 0) {
      field.current?.focus();
    }
  }, [focusAsks]);
  const starters =
    teachers.find((card) => card.slug === teacher)?.starters ?? [];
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
        body: JSON.stringify({ type: 'lesson', subject, teacher }),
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
    <div>
      {/* The cards are outside the lesson form: the request pop-up below
          them has its own form, and a form cannot hold another. */}
      <TeacherCards
        teachers={teachers}
        value={teacher}
        onChange={setTeacher}
        action={
          <RequestTeacher
            teachers={teachers}
            requests={requests}
            demoMode={demoMode}
            onUse={(next) => {
              setTeacher(next);
              setFocusAsks((count) => count + 1);
            }}
          />
        }
      />
      <form onSubmit={(event) => void start(event)}>
        <h2 className='mb-3.5 font-display text-[1.625rem] leading-[1.25] font-bold tracking-[-0.035em] max-[700px]:text-[1.375rem]'>
          <label htmlFor='lesson-subject'>What would you like to learn?</label>
        </h2>
        {/* One box, as in a chat: the field, with its button in the corner.
          The box shows the focus of the field. The button has its own row
          below the field, so a subject that wraps to more lines is never
          under it. */}
        <div className='rounded-xl border border-[#d6d5db] bg-white has-[textarea:focus]:border-rose has-[textarea:focus]:shadow-[0_0_0_3px_#dc006e12]'>
          <textarea
            ref={field}
            id='lesson-subject'
            value={subject}
            onChange={(event) =>
              setSubject(event.target.value.replace(/\n/g, ' '))
            }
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
            className='block field-sizing-content max-h-[200px] min-h-[70px] w-full resize-none rounded-t-xl bg-transparent px-[18px] pt-4 pb-1 text-base leading-[1.55] placeholder:text-[#71717c] focus:outline-hidden max-[700px]:px-[13px] max-[700px]:pt-[13px]'
          />
          <div className='flex justify-end px-2.5 pb-2.5'>
            <button
              type='submit'
              disabled={busy}
              className='inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[9px] border border-night bg-night px-[19px] text-base font-semibold text-white hover:bg-[#36343f] disabled:cursor-not-allowed disabled:opacity-60'
            >
              {busy ? 'Starting…' : 'Start lesson'}
            </button>
          </div>
        </div>
        <TeacherSuggestion
          teachers={teachers}
          subject={subject}
          teacher={teacher}
          onUse={(next) => {
            setTeacher(next);
            // The suggestion button goes away: keep keyboard focus here.
            field.current?.focus();
          }}
        />
        <div className='mt-[13px] flex flex-wrap items-center gap-3 text-sm text-dim max-[700px]:gap-[7px]'>
          <span id='lesson-starters'>Try a topic</span>
          <div className='flex flex-wrap gap-2 max-[700px]:gap-1.5'>
            {/* The chips follow the teacher picked above. */}
            {starters.map((starter) => (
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
            A subject teacher stays the same for the whole session. General AI
            can switch once, after the lesson.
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
    </div>
  );
}
