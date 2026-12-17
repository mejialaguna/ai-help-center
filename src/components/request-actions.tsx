'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRouter } from 'next/navigation';

interface Result {
  status?: 'approved' | 'denied';
  emailed?: boolean;
  inviteUrl?: string;
  error?: string;
}

/** Approve and Deny buttons for one pending account request. */
export function RequestActions({ id }: { id: string }): ReactNode {
  const router = useRouter();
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
      if (response.ok && !payload.inviteUrl) {
        router.refresh();
      }
    } catch {
      setResult({ error: 'The request failed. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (result?.inviteUrl) {
    return (
      <div className='text-sm'>
        <p>
          Approved. Email is not set up, so send this sign-in link yourself. It
          works once, within 7 days:
        </p>
        <input
          readOnly
          aria-label='Sign-in link to send'
          value={result.inviteUrl}
          onFocus={(event) => event.currentTarget.select()}
          className='mt-1 w-full rounded border border-stone-400 px-2 py-1 font-mono text-xs'
        />
      </div>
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
