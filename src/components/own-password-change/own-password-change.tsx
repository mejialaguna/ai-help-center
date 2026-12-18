'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { announceAccountChange } from '@/components/use-usage';

const MIN_LENGTH = 12;

/**
 * The admin's own row in the users table: a Change button that opens an
 * inline form. Accept saves the new password; Cancel closes the form.
 */
export function OwnPasswordChange(): ReactNode {
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function close(): void {
    setEditing(false);
    setCurrent('');
    setNext('');
    setError(null);
  }

  async function accept(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (response.ok) {
        close();
        setSaved(true);
        announceAccountChange();
      } else {
        setError(payload?.error ?? 'It failed. Try again.');
      }
    } catch {
      setError('The request failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className='flex flex-wrap items-center gap-2'>
        <button
          type='button'
          onClick={() => {
            setSaved(false);
            setEditing(true);
          }}
          className='btn btn-outline btn-small'
        >
          Change
        </button>
        {saved && (
          <span role='status' className='font-semibold text-cyan-ink'>
            Password changed.
          </span>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void accept(event)}
      className='max-w-xs space-y-3'
    >
      <label className='block'>
        <span className='label'>Current password</span>
        <input
          type='password'
          autoComplete='current-password'
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          required
          maxLength={200}
          className='field mt-0.5 min-h-10! text-base!'
        />
      </label>
      <label className='block'>
        <span className='label'>New password</span>
        <input
          type='password'
          autoComplete='new-password'
          value={next}
          onChange={(event) => setNext(event.target.value)}
          required
          minLength={MIN_LENGTH}
          maxLength={200}
          className='field mt-0.5 min-h-10! text-base!'
        />
        <span className='help block text-[0.9375rem]!'>
          At least {MIN_LENGTH} characters.
        </span>
      </label>
      <div className='flex gap-2'>
        <button type='submit' disabled={busy} className='btn btn-small'>
          {busy ? 'Saving…' : 'Accept'}
        </button>
        <button
          type='button'
          onClick={close}
          className='btn btn-outline btn-small'
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role='alert' className='alert'>
          {error}
        </p>
      )}
    </form>
  );
}
