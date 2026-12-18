'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { LEVELS } from '@/lib/ai/prompts';
import { LESSON_LEVELS } from '@/lib/ai/types';
import type { LessonLevel } from '@/lib/ai/types';

/**
 * The same limit as MAX_SUBJECT_CHARS in src/lib/sources/sessions.ts. That
 * module is server code, so a client component cannot import it.
 */
const MAX_SUBJECT_CHARS = 120;

export function StartLessonForm(): ReactNode {
  const router = useRouter();
  const [subject, setSubject] = useState('');
  const [level, setLevel] = useState<LessonLevel>('teen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'lesson', subject, level }),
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
      <label htmlFor='lesson-subject' className='label'>
        Subject
      </label>
      <input
        id='lesson-subject'
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
        required
        minLength={2}
        maxLength={MAX_SUBJECT_CHARS}
        placeholder='How do vaccines work?'
        className='field mt-1'
      />

      <p id='lesson-level-label' className='label mt-5'>
        Level
      </p>
      <div
        role='group'
        aria-labelledby='lesson-level-label'
        className='mt-1.5 flex gap-7'
      >
        {LESSON_LEVELS.map((value) => (
          <button
            key={value}
            type='button'
            aria-pressed={level === value}
            onClick={() => setLevel(value)}
            className='choice'
          >
            {LEVELS[value].label}
          </button>
        ))}
      </div>

      <button type='submit' disabled={busy} className='btn mt-5'>
        {busy ? 'Starting…' : 'Start the lesson'}
      </button>

      {error && (
        <p role='alert' className='alert mt-4'>
          {error}
        </p>
      )}
      <p className='help mt-5 text-[0.9375rem]'>
        Lessons are saved in My sessions, where only you can open them: 24 hours
        in this browser, or 30 days when you are signed in.
      </p>
    </form>
  );
}
