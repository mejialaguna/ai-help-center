'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { ConfirmDialog } from '@/components/confirm-dialog';

type Pending = { kind: 'status'; active: boolean } | { kind: 'delete' } | null;

async function send(userId: string, init: RequestInit): Promise<string | null> {
  try {
    const response = await fetch(`/api/admin/users/${userId}`, init);
    if (response.ok) {
      return null;
    }
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    return payload?.error ?? 'It failed. Try again.';
  } catch {
    return 'The request failed. Try again.';
  }
}

/**
 * The Seat and Delete cells of one user row: an Active/Deactivated select
 * and a Delete button. Each change opens a pop-up; nothing happens until the
 * admin confirms.
 */
export function UserSeatControls({
  userId,
  username,
  active,
}: {
  userId: string;
  username: string;
  active: boolean;
}): ReactNode {
  const router = useRouter();
  const [isActive, setIsActive] = useState(active);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close(): void {
    setPending(null);
    setError(null);
  }

  async function confirm(): Promise<void> {
    if (!pending) {
      return;
    }
    setBusy(true);
    setError(null);
    const failure =
      pending.kind === 'delete'
        ? await send(userId, { method: 'DELETE' })
        : await send(userId, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: pending.active }),
          });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    if (pending.kind === 'status') {
      setIsActive(pending.active);
    }
    close();
    // Reload the server-rendered table: a deleted row disappears.
    router.refresh();
  }

  const deactivating = pending?.kind === 'status' && !pending.active;

  return (
    <>
      <td className='py-2 pr-4'>
        <label className='sr-only' htmlFor={`seat-${userId}`}>
          Seat of {username}
        </label>
        <select
          id={`seat-${userId}`}
          value={isActive ? 'active' : 'deactivated'}
          onChange={(event) =>
            setPending({
              kind: 'status',
              active: event.target.value === 'active',
            })
          }
          className={`rounded border px-2 py-1 text-sm ${
            isActive
              ? 'border-stone-400'
              : 'border-red-400 bg-red-50 text-red-900'
          }`}
        >
          <option value='active'>Active</option>
          <option value='deactivated'>Deactivated</option>
        </select>
      </td>
      <td className='py-2'>
        <button
          type='button'
          onClick={() => setPending({ kind: 'delete' })}
          className='rounded border border-red-700 px-3 py-1 text-sm font-semibold text-red-800 hover:bg-red-50'
        >
          Delete
        </button>
        <ConfirmDialog
          open={pending !== null}
          title={
            pending?.kind === 'delete'
              ? `Delete ${username}?`
              : deactivating
                ? `Deactivate ${username}?`
                : `Activate ${username}?`
          }
          confirmLabel={
            pending?.kind === 'delete'
              ? 'Yes, delete'
              : deactivating
                ? 'Yes, deactivate'
                : 'Yes, activate'
          }
          danger={pending?.kind === 'delete' || deactivating}
          busy={busy}
          error={error}
          onConfirm={() => void confirm()}
          onCancel={close}
        >
          {pending?.kind === 'delete' ? (
            <p>
              This removes the account, its sign-ins and its seat requests for
              good. It cannot be undone.
            </p>
          ) : deactivating ? (
            <p>
              They are signed out on every device and cannot sign in until you
              activate the seat again.
            </p>
          ) : (
            <p>They can sign in again with their current password.</p>
          )}
        </ConfirmDialog>
      </td>
    </>
  );
}
