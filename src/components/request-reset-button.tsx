'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

/** Sends the signed-in user's password reset request to the admin. */
export function RequestResetButton(): ReactNode {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/account/reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (response.ok) {
        setMessage(payload?.message ?? 'Request sent.');
      } else {
        setError(payload?.error ?? 'The request failed. Try again.');
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (message) {
    return (
      <p role='status' className='mt-4 max-w-md text-sm text-stone-700'>
        {message}
      </p>
    );
  }
  return (
    <div className='mt-4'>
      <button
        type='button'
        disabled={busy}
        onClick={() => void send()}
        className='rounded-md border border-stone-900 px-4 py-2 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50'
      >
        {busy ? 'Sending…' : 'Request a password reset'}
      </button>
      {error && (
        <p role='alert' className='mt-3 text-sm text-red-700'>
          {error}
        </p>
      )}
    </div>
  );
}
