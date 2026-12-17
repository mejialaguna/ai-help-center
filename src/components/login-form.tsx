'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

export function LoginForm(): ReactNode {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/login-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (response.ok) {
        setMessage(payload?.message ?? 'Check your email.');
      } else {
        setError(payload?.error ?? 'Something went wrong. Try again.');
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className='mt-6 max-w-md rounded-lg border border-stone-300 bg-white p-6'
    >
      <label htmlFor='login-email' className='text-sm font-semibold'>
        Email address
      </label>
      <input
        id='login-email'
        type='email'
        autoComplete='email'
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        required
        maxLength={254}
        className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
      />
      <button
        type='submit'
        disabled={busy}
        className='mt-4 rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
      >
        {busy ? 'Sending…' : 'Email me a sign-in link'}
      </button>
      {message && (
        <p role='status' className='mt-3 text-sm text-stone-700'>
          {message}
        </p>
      )}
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
