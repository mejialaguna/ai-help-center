'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import {
  fileHint,
  FilePicker,
  UploadError,
  uploadForm,
  useFileDrop,
} from '@/components/file-picker';
import { Icon } from '@/components/icons';
import { GENERAL } from '@/lib/ai/teachers';
import { fileProblem, MAX_FILE_BYTES } from '@/lib/sources/limits';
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
  maxFileBytes = MAX_FILE_BYTES,
}: {
  /** The teachers a learner can pick, in order. */
  teachers: TeacherCard[];
  /** The learner's own newest teacher requests. */
  requests?: MyTeacherRequest[];
  /** True when no AI model is on (AI_PROVIDER=mock): no AI badges. */
  demoMode?: boolean;
  /** The largest file this learner can upload. */
  maxFileBytes?: number;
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
  // A PDF or an image the lesson explains. With one, the subject may be
  // empty: the file name stands in.
  const [file, setFile] = useState<File | null>(null);
  function takeFile(next: File): void {
    const problem = fileProblem(next, maxFileBytes);
    // A refused file leaves the one attached before, and says so.
    setError(problem && file ? `${problem} We kept ${file.name}.` : problem);
    if (!problem) {
      setFile(next);
    }
  }
  const drop = useFileDrop(takeFile, busy);
  const left = MAX_SUBJECT_CHARS - subject.length;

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
      let init: RequestInit;
      if (file) {
        init = {
          method: 'POST',
          body: await uploadForm({ type: 'lesson', subject, teacher }, file),
        };
      } else {
        init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'lesson', subject, teacher }),
        };
      }
      const response = await fetch('/api/sessions', init);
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
    } catch (caught) {
      setError(
        caught instanceof UploadError
          ? caught.message
          : 'The request failed. Check your connection and try again.',
      );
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
        {/* A file dropped on the box is attached to the lesson. */}
        <div
          {...drop.handlers}
          className={`rounded-xl border has-[textarea:focus]:border-rose has-[textarea:focus]:shadow-[0_0_0_3px_#dc006e12] ${
            drop.dragging
              ? 'border-rose bg-[#fff6fb] ring-3 ring-[#dc006e22]'
              : 'border-[#d6d5db] bg-white'
          }`}
        >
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
            required={!file}
            minLength={file ? undefined : 2}
            maxLength={MAX_SUBJECT_CHARS}
            rows={2}
            aria-describedby='lesson-subject-count lesson-file-tip lesson-starters'
            placeholder={
              file
                ? 'Ask about the file, or leave this empty…'
                : 'Enter a topic or ask a question…'
            }
            className='block field-sizing-content max-h-[200px] min-h-[70px] w-full resize-none rounded-t-xl bg-transparent px-[18px] pt-4 pb-1 text-base leading-[1.55] placeholder:text-[#71717c] focus:outline-hidden max-[700px]:px-[13px] max-[700px]:pt-[13px]'
          />
          {/* Only text before the button, so Tab still goes from the field
              straight to Start lesson. The file control is below the box. */}
          <div className='flex items-center justify-between gap-2.5 pr-2.5 pb-2.5 pl-[18px] max-[700px]:pl-[13px]'>
            <span
              id='lesson-subject-count'
              className={`text-sm tabular-nums ${
                left <= 50 ? 'font-semibold text-[#992b33]' : 'text-dim'
              }`}
            >
              {left.toLocaleString('en-US')}{' '}
              {left === 1 ? 'character' : 'characters'} left
            </span>
            <button
              type='submit'
              disabled={busy}
              className='inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[9px] border border-night bg-night px-[19px] text-base font-semibold text-white hover:bg-[#36343f] disabled:cursor-not-allowed disabled:opacity-60'
            >
              {busy ? 'Starting…' : 'Start lesson'}
            </button>
          </div>
        </div>
        <div className='mt-3'>
          <FilePicker
            id='lesson-file'
            file={file}
            onFile={takeFile}
            onRemove={() => {
              setFile(null);
              setError(null);
            }}
            disabled={busy}
            label='Attach a file'
            describedBy='lesson-file-tip'
          />
        </div>
        <p
          id='lesson-file-tip'
          className='mt-2 text-sm leading-[1.55] text-dim'
        >
          {file
            ? 'The lesson explains the attached file. We keep the file with the lesson.'
            : `You can attach a file or drop it on the box: ${fileHint(maxFileBytes)}`}{' '}
          An image is read by the AI once, and that uses one of today&rsquo;s AI
          requests.
        </p>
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
            {file
              ? 'The lesson explains your file, and adds the AI’s own knowledge. Check important facts elsewhere.'
              : 'Lessons come from the AI’s own knowledge. They have no sources to check, so check important facts elsewhere.'}
          </span>
        </p>
      </form>
    </div>
  );
}
