'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import {
  Actions,
  ErrorLine,
  FIELD,
  LABEL,
  Modal,
  PRIMARY,
  SECONDARY,
  send,
} from '@/components/modal';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';

/**
 * The same limits as TEACHER_TYPE_MAX_CHARS and TEACHER_DETAILS_MAX_CHARS in
 * src/lib/teachers/requests.ts. That module is server code.
 */
const TYPE_MAX_CHARS = 60;
const DETAILS_MAX_CHARS = 300;

/** One of the learner's own requests, as /learn lists it. */
export interface MyTeacherRequest {
  id: string;
  type: string;
  status:
    | 'reviewing'
    | 'redirected'
    | 'declined'
    | 'needs_approval'
    | 'denied'
    | 'building'
    | 'live'
    | 'failed';
  teacherSlug: string | null;
  /** Milliseconds since 1970, UTC. */
  createdAt: number;
}

/** What the learner reads about a request. Never the admin's details. */
function statusLine(request: MyTeacherRequest, name: string | null): string {
  switch (request.status) {
    case 'reviewing':
      return 'We are checking it.';
    case 'building':
      return 'Your teacher is being made. Check back in a few minutes.';
    case 'needs_approval':
    case 'failed':
      return 'A person is reviewing it.';
    case 'live':
      return name ? `The ${name} teacher is ready.` : 'Your teacher is ready.';
    case 'redirected':
      return name
        ? `The ${name} teacher can already help.`
        : 'A teacher we have can already help.';
    case 'declined':
    case 'denied':
      return 'We did not add a teacher for this.';
  }
}

/**
 * "Request a teacher" under the teacher cards: a pop-up that asks for a
 * subject, and the learner's newest requests with what happened to them.
 * A teacher that is ready, or one that already fits, can be picked here.
 */
export function RequestTeacher({
  teachers,
  requests,
  onUse,
}: {
  teachers: TeacherCard[];
  requests: MyTeacherRequest[];
  onUse: (teacher: Teacher) => void;
}): ReactNode {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const nameOf = (slug: string | null): string | null =>
    teachers.find((card) => card.slug === slug)?.name ?? null;
  const waiting = requests.some(
    (request) =>
      request.status === 'building' || request.status === 'reviewing',
  );
  // 'Check again' goes away once nothing is waiting. If it was pressed,
  // focus moves to the first 'Use the … teacher' button, or to the list.
  const listRef = useRef<HTMLElement>(null);
  const checked = useRef(false);
  useEffect(() => {
    if (!waiting && checked.current) {
      checked.current = false;
      const list = listRef.current;
      (list?.querySelector('button') ?? list)?.focus();
    }
  }, [waiting]);

  return (
    <div className='mt-4 text-sm text-dim'>
      <p>
        Do not see your subject?{' '}
        <button
          type='button'
          onClick={() => setOpen(true)}
          className='cursor-pointer font-semibold text-[#a60053] underline underline-offset-[3px] hover:text-[#7d003f]'
        >
          Request a teacher
        </button>
      </p>
      {requests.length > 0 && (
        <section
          ref={listRef}
          tabIndex={-1}
          aria-label='Your teacher requests'
          className='mt-2'
        >
          {/* Polite: a screen reader hears a status that changes. */}
          <ul aria-live='polite' className='flex flex-col gap-1.5'>
            {requests.map((request) => {
              const name = nameOf(request.teacherSlug);
              const usable =
                (request.status === 'live' ||
                  request.status === 'redirected') &&
                request.teacherSlug !== null &&
                name !== null;
              return (
                <li
                  key={request.id}
                  className='flex flex-wrap items-center gap-x-2 gap-y-1'
                >
                  <span className='font-semibold text-[#46454f] [overflow-wrap:anywhere]'>
                    {request.type}:
                  </span>
                  <span>{statusLine(request, name)}</span>
                  {usable && request.teacherSlug !== null && (
                    <button
                      type='button'
                      onClick={() => {
                        if (request.teacherSlug !== null) {
                          onUse(request.teacherSlug);
                        }
                      }}
                      className='cursor-pointer font-semibold text-[#a60053] underline underline-offset-[3px]'
                    >
                      Use the {name} teacher
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {waiting && (
            <button
              type='button'
              onClick={() => {
                checked.current = true;
                router.refresh();
              }}
              className='mt-1.5 cursor-pointer font-semibold text-night underline underline-offset-[3px]'
            >
              Check again
            </button>
          )}
        </section>
      )}
      {open && (
        <RequestDialog
          teachers={teachers}
          onUse={(next) => {
            setOpen(false);
            onUse(next);
            router.refresh();
          }}
          onClose={() => {
            setOpen(false);
            // The list above shows the new request.
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

interface Answer {
  message: string;
  teacher?: { slug: string; name: string };
}

function RequestDialog({
  teachers,
  onUse,
  onClose,
}: {
  teachers: TeacherCard[];
  onUse: (teacher: Teacher) => void;
  onClose: () => void;
}): ReactNode {
  const [type, setType] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const first = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await send('/api/teacher-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, details }),
    });
    setBusy(false);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    const message =
      typeof result.payload?.message === 'string'
        ? result.payload.message
        : 'Thank you. Your request is being processed.';
    const sent = result.payload?.teacher as
      { slug?: unknown; name?: unknown } | undefined;
    const fits = teachers.find(
      (card) => typeof sent?.slug === 'string' && card.slug === sent.slug,
    );
    setAnswer({
      message,
      ...(fits ? { teacher: { slug: fits.slug, name: fits.name } } : {}),
    });
  }

  return (
    <Modal
      title='Request a teacher'
      onClose={onClose}
      busy={busy}
      initialFocus={first}
      view={answer ? 'answer' : 'form'}
    >
      {answer ? (
        <div>
          <p role='status' className='leading-relaxed text-[#46454f]'>
            {answer.message}
          </p>
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            <button type='button' onClick={onClose} className={SECONDARY}>
              Close
            </button>
            {answer.teacher && (
              <button
                type='button'
                onClick={() => {
                  if (answer.teacher) {
                    onUse(answer.teacher.slug);
                  }
                }}
                className={PRIMARY}
              >
                Use the {answer.teacher.name} teacher
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={(event) => void submit(event)}>
          <p className='leading-relaxed text-[#53515d]'>
            Tell us the subject you want a teacher for. We check it against the
            teachers we have. If none of them fits, we make a new one.
          </p>
          <label htmlFor='request-type' className={LABEL}>
            Teacher or subject
          </label>
          <input
            ref={first}
            id='request-type'
            value={type}
            onChange={(event) => setType(event.target.value)}
            required
            minLength={2}
            maxLength={TYPE_MAX_CHARS}
            placeholder='Music, history, cooking…'
            className={FIELD}
          />
          <label htmlFor='request-details' className={LABEL}>
            What do you want to learn?{' '}
            <span className='font-normal text-dim'>(optional)</span>
          </label>
          <textarea
            id='request-details'
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            maxLength={DETAILS_MAX_CHARS}
            rows={3}
            placeholder='I want to learn to read music for the piano.'
            className={`${FIELD} resize-y py-3`}
          />
          <ErrorLine error={error} />
          <Actions
            busy={busy}
            label='Send request'
            busyLabel='Checking…'
            onCancel={onClose}
          />
        </form>
      )}
    </Modal>
  );
}
