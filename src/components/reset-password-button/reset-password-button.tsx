'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { CredentialsBox } from '@/components/credentials-box';
import type { IssuedCredentials } from '@/components/credentials-box';

/** Gives one user a new temporary password. */
export function ResetPasswordButton({
  userId,
  username,
}: {
  userId: string;
  username: string;
}): ReactNode {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    credentials: IssuedCredentials;
    emailed: boolean;
  } | null>(null);

  async function reset(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${userId}/reset`, {
        method: 'POST',
      });
      const payload = (await response.json().catch(() => null)) as {
        credentials?: IssuedCredentials;
        emailed?: boolean;
        error?: string;
      } | null;
      if (response.ok && payload?.credentials) {
        setResult({
          credentials: payload.credentials,
          emailed: payload.emailed === true,
        });
      } else {
        setError(payload?.error ?? 'It failed. Try again.');
      }
    } catch {
      setError('The request failed. Try again.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (result) {
    return (
      <CredentialsBox
        credentials={result.credentials}
        emailed={result.emailed}
      />
    );
  }
  if (confirming) {
    return (
      <div className='flex flex-wrap items-center gap-2 text-sm'>
        <span>Reset the password of {username} and sign them out?</span>
        <button
          type='button'
          disabled={busy}
          onClick={() => void reset()}
          className='rounded bg-stone-900 px-3 py-1 font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
        >
          Yes, reset
        </button>
        <button
          type='button'
          onClick={() => setConfirming(false)}
          className='rounded border border-stone-400 px-3 py-1 font-semibold hover:bg-stone-100'
        >
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className='flex items-center gap-2'>
      <button
        type='button'
        onClick={() => setConfirming(true)}
        className='rounded border border-stone-400 px-3 py-1 text-sm font-semibold hover:bg-stone-100'
      >
        Reset password
      </button>
      {error && (
        <span role='alert' className='text-sm text-red-700'>
          {error}
        </span>
      )}
    </div>
  );
}
