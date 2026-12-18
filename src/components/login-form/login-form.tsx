'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { CapDialog } from '@/components/cap-dialog';

export function LoginForm({
  turnstileSiteKey,
}: {
  turnstileSiteKey?: string;
}): ReactNode {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which request dialog is open: a seat, a password reset, or none.
  const [dialog, setDialog] = useState<'seat' | 'reset' | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        mustChangePassword?: boolean;
        role?: 'user' | 'admin';
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
        setBusy(false);
        return;
      }
      // A full page load, so the header shows the signed-in state.
      window.location.assign(
        payload?.mustChangePassword
          ? '/account/password'
          : payload?.role === 'admin'
            ? '/admin/requests'
            : '/',
      );
    } catch {
      setError('The request failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => void submit(event)}
        className='mt-6 max-w-md rounded-lg border border-stone-300 bg-white p-6'
      >
        <label htmlFor='login-username' className='text-sm font-semibold'>
          Username
        </label>
        <input
          id='login-username'
          autoComplete='username'
          autoCapitalize='none'
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
          maxLength={32}
          className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
        />
        <label
          htmlFor='login-password'
          className='mt-4 block text-sm font-semibold'
        >
          Password
        </label>
        <input
          id='login-password'
          type='password'
          autoComplete='current-password'
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          maxLength={200}
          className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
        />
        <button
          type='submit'
          disabled={busy}
          className='mt-5 rounded-md bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {error && (
          <p
            role='alert'
            className='mt-3 rounded border border-red-400 p-2 text-sm'
          >
            {error}
          </p>
        )}
        <button
          type='button'
          onClick={() => setDialog('reset')}
          className='mt-4 block text-sm underline hover:text-stone-600'
        >
          Forgot your password? Request a reset
        </button>
      </form>

      <div className='mt-6 max-w-md'>
        <p className='text-sm text-stone-700'>No account yet?</p>
        <button
          type='button'
          onClick={() => setDialog('seat')}
          className='mt-2 rounded-md border border-stone-900 px-4 py-2 text-sm font-semibold hover:bg-stone-100'
        >
          Request a seat
        </button>
      </div>

      <CapDialog
        open={dialog !== null}
        limit={null}
        reason={dialog ?? 'seat'}
        onClose={() => setDialog(null)}
        turnstileSiteKey={turnstileSiteKey}
      />
    </>
  );
}
