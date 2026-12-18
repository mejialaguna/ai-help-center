'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import Link from 'next/link';

import { announceAccountChange } from '@/components/use-usage';

const MIN_LENGTH = 12;

export function ChangePasswordForm({
  required,
}: {
  required: boolean;
}): ReactNode {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (next !== confirm) {
      setError('The two new passwords are not the same.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
      } else {
        setDone(true);
        // The header still shows "Choose your password" until it reloads.
        announceAccountChange();
        setCurrent('');
        setNext('');
        setConfirm('');
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div
        role='status'
        className='mt-6 max-w-md rounded-lg border border-green-400 bg-green-50 p-4'
      >
        <p className='font-semibold'>Your password is changed.</p>
        <p className='mt-1 text-sm'>
          Other browsers signed in to your account are signed out.
        </p>
        <Link
          href='/'
          className='mt-3 inline-block text-sm font-semibold underline'
        >
          Go to the home page
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className='mt-6 max-w-md rounded-lg border border-stone-300 bg-white p-6'
    >
      <label htmlFor='current-password' className='text-sm font-semibold'>
        {required ? 'Temporary password' : 'Current password'}
      </label>
      <input
        id='current-password'
        type='password'
        autoComplete='current-password'
        value={current}
        onChange={(event) => setCurrent(event.target.value)}
        required
        maxLength={200}
        className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
      />
      <label
        htmlFor='new-password'
        className='mt-4 block text-sm font-semibold'
      >
        New password
      </label>
      <input
        id='new-password'
        type='password'
        autoComplete='new-password'
        value={next}
        onChange={(event) => setNext(event.target.value)}
        required
        minLength={MIN_LENGTH}
        maxLength={200}
        aria-describedby='new-password-hint'
        className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
      />
      <p id='new-password-hint' className='mt-1 text-xs text-stone-600'>
        At least {MIN_LENGTH} characters. A few words with spaces is fine.
      </p>
      <label
        htmlFor='confirm-password'
        className='mt-4 block text-sm font-semibold'
      >
        New password again
      </label>
      <input
        id='confirm-password'
        type='password'
        autoComplete='new-password'
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        required
        maxLength={200}
        className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
      />
      <button
        type='submit'
        disabled={busy}
        className='mt-5 rounded-md bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
      >
        {busy ? 'Saving…' : 'Change password'}
      </button>
      {error && (
        <p
          role='alert'
          className='mt-3 rounded border border-red-400 p-2 text-sm'
        >
          {error}
        </p>
      )}
    </form>
  );
}
