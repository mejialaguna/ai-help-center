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
      <form onSubmit={(event) => void submit(event)} className='mt-8 max-w-md'>
        <label htmlFor='login-username' className='label'>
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
          className='field mt-1'
        />
        <label htmlFor='login-password' className='label mt-6 block'>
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
          className='field mt-1'
        />
        <button type='submit' disabled={busy} className='btn mt-6'>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {error && (
          <p role='alert' className='alert mt-4'>
            {error}
          </p>
        )}
        <button
          type='button'
          onClick={() => setDialog('reset')}
          className='link mt-5 block cursor-pointer font-label text-[1.0625rem] font-semibold'
        >
          Forgot your password? Request a reset
        </button>
      </form>

      <div className='mt-10 max-w-md border-t border-ink pt-6'>
        <p>No account yet?</p>
        <button
          type='button'
          onClick={() => setDialog('seat')}
          className='btn btn-outline mt-3'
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
