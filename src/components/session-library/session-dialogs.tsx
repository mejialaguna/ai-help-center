'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Icon } from '@/components/icons';
import {
  Actions,
  ErrorLine,
  FIELD,
  H3,
  LABEL,
  Modal,
  PRIMARY,
  SECONDARY,
  send,
} from '@/components/modal';
import { TeacherSelect } from '@/components/start-lesson-form';
import { LEVELS } from '@/lib/ai/prompts';
import type { Teacher } from '@/lib/ai/teachers';
import { LESSON_LEVELS } from '@/lib/ai/types';
import type { LessonLevel } from '@/lib/ai/types';
import { MAX_PASTE_CHARS, MIN_DOCUMENT_CHARS } from '@/lib/sources/limits';
import type { SessionPreview } from '@/lib/sources/sessions';

import { domainOf, fullDate, KINDS, kindOf, sessionHref } from './library-item';

import type { Kind, LibraryItem } from './library-item';

/**
 * The same limits as MAX_NAME_CHARS and MAX_SUBJECT_CHARS in
 * src/lib/sources/sessions.ts, which is server code.
 */
const MAX_NAME_CHARS = 80;
const MAX_SUBJECT_CHARS = 120;

type Loaded =
  | { state: 'loading' }
  | { state: 'failed'; error: string }
  | { state: 'ready'; preview: SessionPreview };

/** A session's summary (or lesson) and its questions, read on open. */
export function PreviewDialog({
  item,
  onRename,
  onClose,
}: {
  item: LibraryItem;
  onRename: () => void;
  onClose: () => void;
}): ReactNode {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    // Started in a timeout that the cleanup clears: React Strict Mode runs
    // this effect twice in development, and the first run's request must not
    // be the one that is cancelled and kept.
    const timer = setTimeout(() => {
      void fetch(`/api/sessions/${item.slug}`, { signal: controller.signal })
        .then(async (response) => {
          const payload = (await response.json().catch(() => null)) as
            (SessionPreview & { error?: string }) | null;
          if (!response.ok || !payload) {
            setLoaded({
              state: 'failed',
              error: payload?.error ?? 'It failed to load. Try again.',
            });
            return;
          }
          setLoaded({ state: 'ready', preview: payload });
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLoaded({
              state: 'failed',
              error: 'The request failed. Check your connection and try again.',
            });
          }
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [item.slug]);

  const { source } = item;
  return (
    <Modal title={item.name} onClose={onClose}>
      <p className='leading-relaxed text-[#53515d] [overflow-wrap:anywhere]'>
        {kindOf(source.kind).label} ·{' '}
        {source.kind === 'url' ? (
          <a
            href={source.url}
            target='_blank'
            rel='noopener noreferrer'
            className='inline-flex items-center gap-1 text-[#a90056] hover:underline'
          >
            {domainOf(source.url)}
            <Icon name='link' size={15} />
            <span className='sr-only'>(opens in a new tab)</span>
          </a>
        ) : source.kind === 'text' ? (
          'Pasted text'
        ) : (
          `${LEVELS[source.level].label} level`
        )}
      </p>
      <p className='mt-3 text-sm leading-relaxed text-[#53515d]'>
        Created {fullDate(item.createdAt)}
        <br />
        Expires {fullDate(item.expiresAt)}
      </p>

      {loaded.state === 'loading' && (
        <p role='status' className='mt-6 text-[#53515d]'>
          Loading…
        </p>
      )}
      {loaded.state === 'failed' && <ErrorLine error={loaded.error} />}
      {loaded.state === 'ready' && <PreviewBody preview={loaded.preview} />}

      <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
        <button type='button' onClick={onRename} className={SECONDARY}>
          Rename
        </button>
        <Link href={sessionHref(item)} className={PRIMARY}>
          Open session
        </Link>
      </div>
    </Modal>
  );
}

function PreviewBody({ preview }: { preview: SessionPreview }): ReactNode {
  const { overview, questions } = preview;
  return (
    <>
      <h3 className={H3}>
        {overview?.kind === 'lesson' ? 'Lesson' : 'Summary'}
      </h3>
      <p className='leading-[1.65] whitespace-pre-line text-[#53515d] [overflow-wrap:anywhere]'>
        {overview?.text ?? 'No summary yet.'}
      </p>
      <h3 className={H3}>Questions and answers ({questions.length})</h3>
      {questions.length === 0 ? (
        <p className='text-[#53515d]'>No questions yet.</p>
      ) : (
        questions.map((entry, index) => (
          <details
            key={entry.id}
            open={index === 0}
            className='border-t border-line py-3.5 text-[#53515d]'
          >
            <summary className='cursor-pointer font-semibold text-night [overflow-wrap:anywhere]'>
              {entry.question}
            </summary>
            <p className='pt-2 leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]'>
              {entry.answer}
            </p>
            {entry.quizQuestions > 0 && (
              <p className='pt-2 text-sm'>
                With a quiz of {entry.quizQuestions}{' '}
                {entry.quizQuestions === 1 ? 'question' : 'questions'}.
              </p>
            )}
          </details>
        ))
      )}
    </>
  );
}

/** Gives a session a new name. */
export function RenameDialog({
  item,
  onDone,
  onClose,
}: {
  item: LibraryItem;
  onDone: () => void;
  onClose: () => void;
}): ReactNode {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send(`/api/sessions/${item.slug}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onDone();
  }

  return (
    <Modal
      title='Rename session'
      onClose={onClose}
      busy={busy}
      initialFocus={nameRef}
    >
      <form onSubmit={(event) => void submit(event)}>
        <label htmlFor='rename-name' className={LABEL}>
          Session name
        </label>
        <input
          ref={nameRef}
          id='rename-name'
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          pattern='.*\S.*'
          maxLength={MAX_NAME_CHARS}
          placeholder='Name your session'
          className={FIELD}
        />
        <ErrorLine error={error} />
        <Actions busy={busy} label='Save changes' onCancel={onClose} />
      </form>
    </Modal>
  );
}

/** Deletes a session, after a yes. */
export function DeleteDialog({
  item,
  onDone,
  onClose,
}: {
  item: LibraryItem;
  onDone: () => void;
  onClose: () => void;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send(`/api/sessions/${item.slug}`, {
      method: 'DELETE',
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onDone();
  }

  return (
    <Modal title='Delete session?' onClose={onClose} busy={busy}>
      <form onSubmit={(event) => void submit(event)}>
        <p className='leading-[1.65] text-[#53515d] [overflow-wrap:anywhere]'>
          “{item.name}” and all of its questions and answers are deleted for
          good.
        </p>
        <ErrorLine error={error} />
        <Actions busy={busy} label='Delete session' danger onCancel={onClose} />
      </form>
    </Modal>
  );
}

/**
 * Starts a session from a web page, pasted text or a lesson subject, with
 * the same request as the home page and Learn, then opens it. A name, if
 * given, is saved right after.
 */
export function NewSessionDialog({
  canLearn,
  onClose,
}: {
  /** Lessons are for signed-in accounts; a visitor is not offered one. */
  canLearn: boolean;
  onClose: () => void;
}): ReactNode {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>('url');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [teacher, setTeacher] = useState<Teacher>('general');
  const [level, setLevel] = useState<LessonLevel>('teen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body =
      kind === 'url'
        ? { type: 'url', url }
        : kind === 'text'
          ? { type: 'text', text }
          : { type: 'lesson', subject, level, teacher };
    const created = await send('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const slug = created.payload?.slug;
    if (created.error || typeof slug !== 'string') {
      setError(created.error ?? 'Something went wrong. Try again.');
      setBusy(false);
      return;
    }
    if (name.trim() !== '') {
      // The session exists either way; a failed rename keeps the title.
      await send(`/api/sessions/${slug}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
    }
    router.push(kind === 'lesson' ? `/learn/${slug}` : `/help/${slug}`);
  }

  return (
    <Modal title='New session' onClose={onClose} busy={busy}>
      <p className='leading-[1.65] text-[#53515d]'>
        Bring a web page or some text and ask about it
        {canLearn ? ', or learn a subject.' : '.'}
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <label htmlFor='new-name' className={LABEL}>
          Session name <span className='font-normal text-dim'>(optional)</span>
        </label>
        <input
          id='new-name'
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={MAX_NAME_CHARS}
          placeholder={
            kind === 'lesson'
              ? 'The subject, if blank'
              : 'The page title, if blank'
          }
          className={FIELD}
        />

        <label htmlFor='new-kind' className={LABEL}>
          Source type
        </label>
        <select
          id='new-kind'
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as Kind);
            setError(null);
          }}
          className={`${FIELD} cursor-pointer`}
        >
          {KINDS.filter((entry) => canLearn || entry.kind !== 'lesson').map(
            (entry) => (
              <option key={entry.kind} value={entry.kind}>
                {entry.label}
              </option>
            ),
          )}
        </select>

        {kind === 'url' && (
          <>
            <label htmlFor='new-url' className={LABEL}>
              Web address
            </label>
            <input
              id='new-url'
              type='url'
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
              pattern='https?://.+'
              placeholder='https://example.com'
              className={FIELD}
            />
          </>
        )}
        {kind === 'text' && (
          <>
            <label htmlFor='new-text' className={LABEL}>
              Text
            </label>
            <textarea
              id='new-text'
              value={text}
              onChange={(event) => setText(event.target.value)}
              required
              minLength={MIN_DOCUMENT_CHARS}
              maxLength={MAX_PASTE_CHARS}
              placeholder='Paste the text here'
              className={`${FIELD} min-h-[110px]! resize-y py-3`}
            />
          </>
        )}
        {kind === 'lesson' && (
          <>
            <label htmlFor='new-subject' className={LABEL}>
              Subject
            </label>
            <input
              id='new-subject'
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              required
              minLength={2}
              maxLength={MAX_SUBJECT_CHARS}
              placeholder='How do vaccines work?'
              className={FIELD}
            />
            <div className='mt-4'>
              <TeacherSelect
                subject={subject}
                value={teacher}
                onChange={setTeacher}
              />
            </div>
            <label htmlFor='new-level' className={LABEL}>
              Level
            </label>
            <select
              id='new-level'
              value={level}
              onChange={(event) => setLevel(event.target.value as LessonLevel)}
              className={`${FIELD} cursor-pointer`}
            >
              {LESSON_LEVELS.map((value) => (
                <option key={value} value={value}>
                  {LEVELS[value].label}
                </option>
              ))}
            </select>
          </>
        )}

        <ErrorLine error={error} />
        <Actions
          busy={busy}
          label='Create session'
          busyLabel='Creating…'
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
