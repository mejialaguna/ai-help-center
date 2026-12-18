'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { CredentialsBox } from '@/components/credentials-box';
import type { IssuedCredentials } from '@/components/credentials-box';

interface Result {
  status?: 'approved' | 'denied';
  emailed?: boolean;
  credentials?: IssuedCredentials;
  error?: string;
}

/** Approve and Deny buttons for one pending account request. */
export function RequestActions({ id }: { id: string }): ReactNode {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function decide(action: 'approve' | 'deny'): Promise<void> {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/requests/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const payload = ((await response.json().catch(() => null)) ??
        {}) as Result;
      setResult(
        response.ok
          ? payload
          : { error: payload.error ?? 'It failed. Try again.' },
      );
    } catch {
      setResult({ error: 'The request failed. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (result?.credentials) {
    return (
      <CredentialsBox
        credentials={result.credentials}
        emailed={result.emailed === true}
      />
    );
  }
  if (result?.status === 'denied') {
    return (
      <span className='text-sm'>
        {result.emailed === true
          ? 'Denied. We emailed them.'
          : 'Denied. The email did not go out, so they were not told.'}
      </span>
    );
  }

  return (
    <div className='flex flex-wrap items-center gap-2'>
      <button
        type='button'
        disabled={busy}
        onClick={() => void decide('approve')}
        className='rounded bg-stone-900 px-3 py-1 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
      >
        Approve
      </button>
      <button
        type='button'
        disabled={busy}
        onClick={() => void decide('deny')}
        className='rounded border border-stone-400 px-3 py-1 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50'
      >
        Deny
      </button>
      {result?.error && (
        <span role='alert' className='text-sm text-red-700'>
          {result.error}
        </span>
      )}
    </div>
  );
}
