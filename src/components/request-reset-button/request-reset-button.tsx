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
      <p role='status' className='success mt-4 max-w-md'>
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
        className='btn btn-outline'
      >
        {busy ? 'Sending…' : 'Request a password reset'}
      </button>
      {error && (
        <p role='alert' className='alert mt-4 max-w-md'>
          {error}
        </p>
      )}
    </div>
  );
}
